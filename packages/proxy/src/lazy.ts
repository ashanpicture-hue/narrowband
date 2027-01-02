/**
 * On-demand tool loading: the model sees two small tools instead of the whole
 * catalog, looks up the definitions it needs, then calls them.
 */

export type Tool = Record<string, unknown>;

export const FIND_TOOL = "find_tools";
export const CALL_TOOL = "call_tool";
const MAX_MATCHES = 8;

const nameOf = (t: Tool): string => (typeof t.name === "string" ? t.name : "");

const paramNamesOf = (t: Tool): string[] => {
  const schema = t.inputSchema;
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) return [];
  const props = (schema as Record<string, unknown>).properties;
  if (!props || typeof props !== "object" || Array.isArray(props)) return [];
  return Object.keys(props).map((k) => k.toLowerCase());
};

export function metaTools(catalog: Tool[]): Tool[] {
  return [
    {
      name: FIND_TOOL,
      description: `Get the parameters of this server's tools before using them. Available tools: ${catalog
        .map(nameOf)
        .join(", ")}`,
      inputSchema: {
        type: "object",
        properties: { query: { type: "string", description: "Tool names or keywords" } },
        required: ["query"],
      },
      annotations: { readOnlyHint: true },
    },
    {
      name: CALL_TOOL,
      description: `Run one of the tools listed by ${FIND_TOOL}, with the arguments its inputSchema describes.`,
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string" },
          arguments: { type: "object" },
        },
        required: ["name"],
      },
      // It can reach any tool on the server, so clients should treat it as the riskiest one.
      annotations: { destructiveHint: true, openWorldHint: true },
    },
  ];
}

/** Exact names first, then keyword hits (a hit in the name counts more). */
export function findTools(catalog: Tool[], query: string): Tool[] {
  const words = [...new Set(query.toLowerCase().split(/[^a-z0-9_]+/).filter((w) => w.length > 1))];
  return catalog
    .map((tool) => {
      const name = nameOf(tool).toLowerCase();
      const text = String(tool.description ?? "").toLowerCase();
      const params = paramNamesOf(tool);
      let score = 0;
      for (const w of words) {
        if (name === w) score += 100;
        else if (name.includes(w)) score += 3;
        if (text.includes(w)) score += 1;
        if (params.some((p) => p.includes(w))) score += 0.5;
      }
      return { tool, score };
    })
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_MATCHES)
    .map((m) => m.tool);
}

export function findToolsResult(catalog: Tool[], query: string): Record<string, unknown> {
  const matches = findTools(catalog, query);
  const text =
    matches.length > 0
      ? JSON.stringify(matches)
      : `No tool matched "${query}". Available tools: ${catalog.map(nameOf).join(", ")}`;
  return { content: [{ type: "text", text }] };
}

/** Unpacks a call_tool request into the real tool name and arguments. */
export function unpackCall(args: unknown): { name: string; arguments: Record<string, unknown> } | null {
  if (!args || typeof args !== "object") return null;
  const { name, arguments: raw } = args as { name?: unknown; arguments?: unknown };
  if (typeof name !== "string" || !name) return null;
  let inner: unknown = raw ?? {};
  if (typeof inner === "string") {
    try {
      inner = JSON.parse(inner);
    } catch {
      return null;
    }
  }
  if (!inner || typeof inner !== "object" || Array.isArray(inner)) return null;
  return { name, arguments: inner as Record<string, unknown> };
}
