export interface McpServerEntry {
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  [key: string]: unknown;
}

export type ServerMap = Record<string, McpServerEntry>;

const PROXY_PKG = "@narrowband/proxy";

/**
 * Parses JSON, tolerating the // and /* *\/ comments and trailing commas that
 * VS Code style config files allow. Comments are not preserved on re-write.
 */
export function parseJsonLoose(src: string): { value: unknown; hadComments: boolean } {
  const text = src.replace(/^\uFEFF/, "");
  try {
    return { value: JSON.parse(text), hadComments: false };
  } catch {
    // fall through to the tolerant parser
  }

  let out = "";
  let hadComments = false;
  let inStr = false;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (inStr) {
      out += c;
      if (c === "\\") {
        out += text[i + 1] ?? "";
        i += 2;
        continue;
      }
      if (c === '"') inStr = false;
      i++;
      continue;
    }
    if (c === '"') {
      inStr = true;
      out += c;
      i++;
      continue;
    }
    if (c === "/" && text[i + 1] === "/") {
      hadComments = true;
      while (i < text.length && text[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && text[i + 1] === "*") {
      hadComments = true;
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++;
      i += 2;
      continue;
    }
    if (c === ",") {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) j++;
      if (text[j] === "}" || text[j] === "]") {
        hadComments = true;
        i++;
        continue;
      }
    }
    out += c;
    i++;
  }
  return { value: JSON.parse(out), hadComments };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/**
 * Finds the server maps inside a client config. Supports Claude Desktop, Cursor,
 * Windsurf, Cline and Claude Code (`mcpServers`), VS Code `.vscode/mcp.json`
 * (`servers`), and VS Code user settings (`mcp.servers`). Maps are returned by
 * reference so callers can edit them in place.
 */
export function findServerMaps(raw: unknown): ServerMap[] {
  if (!isRecord(raw)) return [];
  const maps: ServerMap[] = [];
  if (isRecord(raw.mcpServers)) maps.push(raw.mcpServers as ServerMap);
  if (isRecord(raw.servers)) maps.push(raw.servers as ServerMap);
  if (isRecord(raw.mcp) && isRecord((raw.mcp as Record<string, unknown>).servers)) {
    maps.push((raw.mcp as Record<string, unknown>).servers as ServerMap);
  }
  return maps;
}

export function isWrapped(srv: McpServerEntry): boolean {
  const args = Array.isArray(srv.args) ? srv.args : [];
  return args.slice(0, 3).some((a) => typeof a === "string" && a.startsWith(PROXY_PKG));
}

export interface WrapResult {
  wrapped: string[];
  already: string[];
  skipped: { name: string; reason: string }[];
}

const HEADER_ENV = "NARROWBAND_HEADER_";

export interface WrapOptions {
  /** Also wrap Streamable HTTP (url) servers. */
  remote?: boolean;
  /** Turn on on-demand tool loading for every wrapped server. */
  lazy?: boolean;
}

export function wrapServers(map: ServerMap, version: string, opts: WrapOptions = {}): WrapResult {
  const res: WrapResult = { wrapped: [], already: [], skipped: [] };
  for (const [name, srv] of Object.entries(map)) {
    if (!isRecord(srv)) {
      res.skipped.push({ name, reason: "not an object" });
      continue;
    }
    const isRemote = typeof srv.url === "string" && !srv.command;
    if (!isRemote && (typeof srv.command !== "string" || !srv.command)) {
      res.skipped.push({ name, reason: 'no "command" or "url" field' });
      continue;
    }
    if (isWrapped(srv)) {
      res.already.push(name);
      continue;
    }
    const prefix = ["-y", `${PROXY_PKG}@${version}`, "--name", name, ...(opts.lazy ? ["--lazy"] : [])];

    if (!isRemote) {
      const origArgs = Array.isArray(srv.args) ? srv.args : [];
      srv.args = [...prefix, "--", srv.command as string, ...origArgs];
      srv.command = "npx";
      res.wrapped.push(name);
      continue;
    }

    if (!opts.remote) {
      res.skipped.push({ name, reason: "remote server; add --remote to wrap it" });
      continue;
    }
    if (srv.type === "sse") {
      res.skipped.push({ name, reason: "legacy SSE transport is not supported" });
      continue;
    }
    const headers = isRecord(srv.headers) ? (srv.headers as Record<string, string>) : {};
    const env: Record<string, string> = { ...srv.env };
    const args = [...prefix, "--url", srv.url as string];
    Object.entries(headers).forEach(([header, value], i) => {
      env[`${HEADER_ENV}${i}`] = String(value);
      args.push("--header-env", `${header}=${HEADER_ENV}${i}`);
    });
    if (typeof srv.type === "string") {
      args.push("--remote-type", srv.type);
      srv.type = "stdio";
    }
    delete srv.url;
    delete srv.headers;
    if (Object.keys(env).length > 0) srv.env = env;
    srv.command = "npx";
    srv.args = args;
    res.wrapped.push(name);
  }
  return res;
}

/** Turns a wrapped remote entry back into {url, headers, type}. */
function unwrapRemote(srv: McpServerEntry, args: string[]): boolean {
  const at = args.indexOf("--url");
  if (at === -1 || args[at + 1] === undefined) return false;
  const headers: Record<string, string> = {};
  const env: Record<string, string> = { ...srv.env };
  let type: string | undefined;
  for (let i = 0; i < args.length - 1; i++) {
    if (args[i] === "--remote-type") type = args[i + 1];
    if (args[i] !== "--header-env") continue;
    const eq = args[i + 1].indexOf("=");
    const key = args[i + 1].slice(eq + 1);
    headers[args[i + 1].slice(0, eq)] = env[key] ?? "";
    delete env[key];
  }
  srv.url = args[at + 1];
  delete srv.command;
  delete srv.args;
  if (type) srv.type = type;
  else delete srv.type;
  if (Object.keys(headers).length > 0) srv.headers = headers;
  if (Object.keys(env).length > 0) srv.env = env;
  else delete srv.env;
  return true;
}

export interface UnwrapResult {
  unwrapped: string[];
  untouched: string[];
}

export function unwrapServers(map: ServerMap): UnwrapResult {
  const res: UnwrapResult = { unwrapped: [], untouched: [] };
  for (const [name, srv] of Object.entries(map)) {
    if (!isRecord(srv) || !isWrapped(srv)) continue;
    const args = srv.args as string[];
    const sep = args.indexOf("--");
    if (sep === -1 && unwrapRemote(srv, args)) {
      res.unwrapped.push(name);
      continue;
    }
    if (sep === -1 || args[sep + 1] === undefined) {
      res.untouched.push(name);
      continue;
    }
    srv.command = args[sep + 1];
    const rest = args.slice(sep + 2);
    if (rest.length > 0) srv.args = rest;
    else delete srv.args;
    res.unwrapped.push(name);
  }
  return res;
}
