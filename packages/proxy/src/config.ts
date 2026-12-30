import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { z } from "zod";

const own = <T>(o: Record<string, T>, k: string): T | undefined =>
  Object.hasOwn(o, k) ? o[k] : undefined;

/**
 * Tools whose output is usually file content the model may edit or re-write.
 * Cutting the middle out of such output is dangerous, so they are never bounded
 * unless you remove them via `boundExclude` in your config.
 */
export const DEFAULT_BOUND_EXCLUDE = [
  "read_file",
  "read_text_file",
  "read_multiple_files",
  "read_media_file",
  "get_file_contents",
];

const ToolBudgetSchema = z.object({
  maxResponseTokens: z.number().int().min(0).optional(),
});

const ServerConfigSchema = z.object({
  allow: z.array(z.string()).optional(),
  deny: z.array(z.string()).optional(),
  maxResponseTokens: z.number().int().min(0).optional(),
  descMaxChars: z.number().int().min(1).optional(),
  slim: z.boolean().optional(),
  bound: z.boolean().optional(),
  boundExclude: z.array(z.string()).optional(),
  keepOutputSchema: z.boolean().optional(),
  lazy: z.boolean().optional(),
  tools: z.record(z.string(), ToolBudgetSchema).optional(),
});

const DefaultsSchema = z.object({
  maxResponseTokens: z.number().int().min(0).default(2000),
  descMaxChars: z.number().int().min(1).default(160),
  slim: z.boolean().default(true),
  bound: z.boolean().default(true),
  boundExclude: z.array(z.string()).default([...DEFAULT_BOUND_EXCLUDE]),
  keepOutputSchema: z.boolean().default(false),
  lazy: z.boolean().default(false),
});

export const NarrowbandConfigSchema = z.object({
  defaults: DefaultsSchema.prefault({}),
  servers: z.record(z.string(), ServerConfigSchema).default({}),
  profiles: z.record(z.string(), z.record(z.string(), ServerConfigSchema)).default({}),
});

export type ToolBudgetConfig = z.infer<typeof ToolBudgetSchema>;
export type ServerConfig = z.infer<typeof ServerConfigSchema>;
export type DefaultsConfig = z.infer<typeof DefaultsSchema>;
export type NarrowbandConfig = z.infer<typeof NarrowbandConfigSchema>;

export interface ResolvedServerConfig {
  maxResponseTokens: number;
  descMaxChars: number;
  slim: boolean;
  bound: boolean;
  boundExclude: string[];
  keepOutputSchema: boolean;
  /** Load tool definitions on demand instead of listing all of them. */
  lazy: boolean;
  allow?: string[];
  deny?: string[];
  tools: Record<string, ToolBudgetConfig>;
}

/**
 * Loads and validates narrowband.json from explicit path, ./narrowband.json, or ~/.narrowband/config.json.
 * Returns zero-config defaults if no file exists.
 * Throws an Error with a readable message on a missing explicit path, invalid JSON,
 * or schema validation failure (the CLI prints it and exits with code 1).
 */
export function loadConfig(explicitPath?: string): NarrowbandConfig {
  const candidates = explicitPath
    ? [resolve(explicitPath)]
    : [
        resolve(process.cwd(), "narrowband.json"),
        join(homedir(), ".narrowband", "config.json"),
      ];

  let foundPath: string | null = null;
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      foundPath = candidate;
      break;
    }
  }

  if (explicitPath && !foundPath) {
    throw new Error(`config file not found at ${resolve(explicitPath)}. Check --config path.`);
  }

  if (!foundPath) {
    return NarrowbandConfigSchema.parse({});
  }

  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(foundPath, "utf8"));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`failed to parse ${foundPath}: ${msg}`);
  }

  const parsed = NarrowbandConfigSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  - ${issue.path.length > 0 ? issue.path.join(".") : "(root)"}: ${issue.message}`)
      .join("\n");
    throw new Error(`invalid config in ${foundPath}:\n${details}`);
  }

  return parsed.data;
}

/**
 * Resolves effective settings for a specific server, applying optional CLI overrides and profile.
 */
export function resolveServerConfig(
  config: NarrowbandConfig,
  serverName: string,
  overrides?: {
    maxResponseTokens?: number;
    descMaxChars?: number;
    slim?: boolean;
    bound?: boolean;
    lazy?: boolean;
    profile?: string;
  }
): ResolvedServerConfig {
  const baseServer = own(config.servers, serverName) ?? {};
  const profile = overrides?.profile;
  const profileMap = profile === undefined ? undefined : own(config.profiles, profile);
  if (profile !== undefined && profileMap === undefined) {
    const names = Object.keys(config.profiles).sort().map((name) => JSON.stringify(name));
    const available = names.length ? `Available profiles: ${names.join(", ")}.` : "No profiles are configured.";
    throw new Error(`unknown --profile ${JSON.stringify(profile)}. ${available}`);
  }
  const profileServer = (profileMap ? own(profileMap, serverName) : undefined) ?? {};

  return {
    maxResponseTokens:
      overrides?.maxResponseTokens ??
      profileServer.maxResponseTokens ??
      baseServer.maxResponseTokens ??
      config.defaults.maxResponseTokens,
    descMaxChars:
      overrides?.descMaxChars ??
      profileServer.descMaxChars ??
      baseServer.descMaxChars ??
      config.defaults.descMaxChars,
    slim:
      overrides?.slim ??
      profileServer.slim ??
      baseServer.slim ??
      config.defaults.slim,
    bound:
      overrides?.bound ??
      profileServer.bound ??
      baseServer.bound ??
      config.defaults.bound,
    boundExclude:
      profileServer.boundExclude ??
      baseServer.boundExclude ??
      config.defaults.boundExclude,
    keepOutputSchema:
      profileServer.keepOutputSchema ??
      baseServer.keepOutputSchema ??
      config.defaults.keepOutputSchema,
    lazy: overrides?.lazy ?? profileServer.lazy ?? baseServer.lazy ?? config.defaults.lazy,
    allow: profileServer.allow ?? baseServer.allow,
    deny: profileServer.deny ?? baseServer.deny,
    tools: {
      ...(baseServer.tools ?? {}),
      ...(profileServer.tools ?? {}),
    },
  };
}
