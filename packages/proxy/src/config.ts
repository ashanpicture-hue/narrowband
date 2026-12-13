import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { z } from "zod";

const own = <T>(o: Record<string, T>, k: string): T | undefined =>
  Object.hasOwn(o, k) ? o[k] : undefined;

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
  keepOutputSchema: z.boolean().optional(),
  tools: z.record(z.string(), ToolBudgetSchema).optional(),
});

const DefaultsSchema = z.object({
  maxResponseTokens: z.number().int().min(0).default(2000),
  descMaxChars: z.number().int().min(1).default(160),
  slim: z.boolean().default(true),
  bound: z.boolean().default(true),
  keepOutputSchema: z.boolean().default(false),
});

export const NarrowbandConfigSchema = z.object({
  defaults: DefaultsSchema.prefault({}),
  servers: z.record(z.string(), ServerConfigSchema).default({}),
  profiles: z.record(z.string(), z.record(z.string(), ServerConfigSchema)).default({}),
  license: z.string().optional(),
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
  keepOutputSchema: boolean;
  allow?: string[];
  deny?: string[];
  tools: Record<string, ToolBudgetConfig>;
}

/**
 * Loads and validates narrowband.json from explicit path, ./narrowband.json, or ~/.narrowband/config.json.
 * Returns zero-config defaults if no file exists.
 * Exits with code 1 on invalid JSON or schema validation failure.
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
    profile?: string;
  }
): ResolvedServerConfig {
  const baseServer = own(config.servers, serverName) ?? {};
  const profileServer =
    overrides?.profile && config.profiles[overrides.profile]
      ? own(config.profiles[overrides.profile], serverName) ?? {}
      : {};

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
    keepOutputSchema:
      profileServer.keepOutputSchema ??
      baseServer.keepOutputSchema ??
      config.defaults.keepOutputSchema,
    allow: profileServer.allow ?? baseServer.allow,
    deny: profileServer.deny ?? baseServer.deny,
    tools: {
      ...(baseServer.tools ?? {}),
      ...(profileServer.tools ?? {}),
    },
  };
}
