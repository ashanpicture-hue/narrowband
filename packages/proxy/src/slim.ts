import type { ResolvedServerConfig } from "./config.js";

const CONSTRAINING_FORMATS = new Set(["date-time", "uri", "email"]);
const BOILERPLATE_RE = /^(this tool allows you to|use this tool to|allows you to|used to)\s+/i;
const CONSTRAINT_RE = /\b(must|never|only|requires|do not|don't|cannot|warning)\b/i;
const HINT_KEYS = new Set(["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"]);
const PROP_DESC_MAX = 80;

const globCache = new Map<string, RegExp>();

/**
 * Matches a tool name against a simple glob pattern (* and ?).
 */
export function matchGlob(pattern: string, value: string): boolean {
  let re = globCache.get(pattern);
  if (!re) {
    const escaped = pattern
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*+/g, ".*")
      .replace(/\?/g, ".");
    re = new RegExp(`^${escaped}$`);
    globCache.set(pattern, re);
  }
  return re.test(value);
}

/**
 * Checks whether a tool is permitted by allow/deny lists.
 */
export function isToolAllowed(
  toolName: string,
  config: Pick<ResolvedServerConfig, "allow" | "deny">
): boolean {
  if (config.allow && config.allow.length > 0) {
    const allowed = config.allow.some((pat) => matchGlob(pat, toolName));
    if (!allowed) return false;
  }
  if (config.deny && config.deny.length > 0) {
    const denied = config.deny.some((pat) => matchGlob(pat, toolName));
    if (denied) return false;
  }
  return true;
}

function truncateOnWord(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const slice = text.slice(0, maxChars);
  const lastSpace = slice.lastIndexOf(" ");
  if (lastSpace > Math.floor(maxChars * 0.5)) {
    return slice.slice(0, lastSpace).trimEnd() + "…";
  }
  return slice.trimEnd() + "…";
}

function cleanToolDescription(raw: string, maxChars: number): string {
  let text = raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^\s{0,3}(?:#{1,6}|>)\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

  text = text.replace(BOILERPLATE_RE, "");
  if (text.length > 0) {
    text = text[0].toUpperCase() + text.slice(1);
  }

  // Split sentences without breaking on e.g., i.e., or version numbers like v1.2
  const sentences = text
    .split(/(?<!\b(?:e\.g|i\.e|etc|vs|v\d+))(?<!\d)[.!?]\s+(?=[A-Z])/g)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length > 0) {
    const lead = sentences[0];
    const constraints = sentences.slice(1).filter((s) => CONSTRAINT_RE.test(s));
    if (constraints.length === 0) {
      let out = lead;
      if (!/[.!?]$/.test(out)) out += ".";
      return truncateOnWord(out, maxChars);
    }

    let constraintText = constraints.join(". ");
    if (!/[.!?]$/.test(constraintText)) constraintText += ".";

    // Truncate the non-constraint lead sentence first so constraint sentences stay intact.
    const leadBudget = maxChars - constraintText.length - 2;
    if (leadBudget >= 20) {
      const trimmedLead = truncateOnWord(lead, leadBudget);
      const sep = /[.!?…]$/.test(trimmedLead) ? " " : ". ";
      return `${trimmedLead}${sep}${constraintText}`;
    }
    return truncateOnWord(constraintText, maxChars);
  }

  return truncateOnWord(text, maxChars);
}

function cleanPropertyDescription(raw: string, propName: string): string | undefined {
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned) return undefined;

  const normDesc = cleaned.toLowerCase().replace(/[^a-z0-9]/g, "");
  const normProp = propName.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (
    normDesc === normProp ||
    normDesc === `the${normProp}` ||
    normDesc === `${normProp}value` ||
    normDesc === `the${normProp}value`
  ) {
    return undefined;
  }

  if (cleaned.length <= PROP_DESC_MAX) return cleaned;
  // Same sentence-aware shortening as tool descriptions, so "must be base64" style
  // constraints survive instead of being hard-cut.
  return cleanToolDescription(cleaned, PROP_DESC_MAX);
}

function slimSchemaNode(node: unknown, propName?: string): unknown {
  if (Array.isArray(node)) {
    return node.map((item) => slimSchemaNode(item));
  }
  if (node === null || typeof node !== "object") {
    return node;
  }

  const obj = node as Record<string, unknown>;
  const out: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(obj)) {
    if (key === "$schema" || key === "$id" || key === "$comment" || key === "examples") {
      continue;
    }
    if (key === "additionalProperties" && value === true) {
      continue;
    }
    if (key === "title" && propName && typeof value === "string") {
      if (value.toLowerCase().replace(/[^a-z0-9]/g, "") === propName.toLowerCase().replace(/[^a-z0-9]/g, "")) {
        continue;
      }
    }
    if (key === "format" && typeof value === "string" && !CONSTRAINING_FORMATS.has(value)) {
      continue;
    }
    if (key === "description" && typeof value === "string" && propName) {
      const shortened = cleanPropertyDescription(value, propName);
      if (shortened) {
        out.description = shortened;
      }
      continue;
    }
    if (key === "properties" && value && typeof value === "object" && !Array.isArray(value)) {
      const slimProps: Record<string, unknown> = {};
      for (const [pKey, pVal] of Object.entries(value as Record<string, unknown>)) {
        Object.defineProperty(slimProps, pKey, {
          value: slimSchemaNode(pVal, pKey),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      out.properties = slimProps;
      continue;
    }
    if (key === "items") {
      out.items = slimSchemaNode(value);
      continue;
    }
    if ((key === "anyOf" || key === "oneOf" || key === "allOf") && Array.isArray(value)) {
      out[key] = value.map((v) => slimSchemaNode(v));
      continue;
    }

    out[key] = value;
  }

  return out;
}

export interface SlimResult {
  result: Record<string, unknown>;
  totalTools: number;
  keptTools: number;
}

/**
 * Slims a tools/list result object according to resolved server config.
 * Returns a new result object without mutating the input.
 */
export function slimToolsList(
  result: Record<string, unknown>,
  config: ResolvedServerConfig
): SlimResult {
  const tools = Array.isArray(result.tools)
    ? (result.tools as Record<string, unknown>[]).filter((t) => t !== null && typeof t === "object")
    : [];
  const totalTools = tools.length;

  const filtered = tools.filter((tool) => {
    const name = typeof tool.name === "string" ? tool.name : "";
    return isToolAllowed(name, config);
  });

  if (!config.slim) {
    return {
      result: { ...result, tools: filtered },
      totalTools,
      keptTools: filtered.length,
    };
  }

  const slimmedTools = filtered.map((tool) => {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(tool)) {
      if (key === "outputSchema" && !config.keepOutputSchema) {
        continue;
      }
      if (key === "annotations" && value && typeof value === "object" && !Array.isArray(value)) {
        const hints: Record<string, unknown> = {};
        for (const [aKey, aVal] of Object.entries(value as Record<string, unknown>)) {
          if (HINT_KEYS.has(aKey)) {
            hints[aKey] = aVal;
          }
        }
        if (Object.keys(hints).length > 0) {
          out.annotations = hints;
        }
        continue;
      }
      if (key === "description" && typeof value === "string") {
        const cleaned = cleanToolDescription(value, config.descMaxChars);
        if (cleaned) out.description = cleaned;
        continue;
      }
      if (key === "inputSchema") {
        out.inputSchema = slimSchemaNode(value);
        continue;
      }
      out[key] = value;
    }
    return out;
  });

  return {
    result: { ...result, tools: slimmedTools },
    totalTools,
    keptTools: slimmedTools.length,
  };
}
