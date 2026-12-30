export { spawnChild } from "./spawn.js";
import { createInterface } from "node:readline";
import { connectUpstream, type Upstream, type UpstreamTarget } from "./upstream.js";
import { CALL_TOOL, FIND_TOOL, findToolsResult, metaTools, unpackCall, type Tool } from "./lazy.js";
import type { ResolvedServerConfig } from "./config.js";
import { isToolAllowed, slimToolsList } from "./slim.js";
import { boundToolResult } from "./bound.js";
import { estimateJsonTokens, modelView } from "./tokens.js";
import { appendSavingsLog, type SavingsLogEntry } from "./log.js";

export { NarrowbandConfigSchema, resolveServerConfig } from "./config.js";
export { countJsonTokens, countTokens, modelView } from "./tokens.js";
export { slimToolsList, isToolAllowed } from "./slim.js";
export { boundToolResult } from "./bound.js";
export { measureServer } from "./audit.js";
export { metaTools } from "./lazy.js";

const MAX_PENDING = 1000;

interface PendingRequest {
  method: string;
  toolName?: string;
}

interface JsonRpcMessage {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: unknown;
}

export interface ProxyOptions {
  serverName: string;
  /** Local server: the command to spawn. */
  command?: string;
  args?: string[];
  /** Remote server: a Streamable HTTP endpoint, used instead of `command`. */
  url?: string;
  headers?: Record<string, string>;
  config: ResolvedServerConfig;
  logPath?: string;
  dryRun?: boolean;
  /** Suppress the one-line startup summary on stderr. */
  quiet?: boolean;
  /** Shown in the startup summary. */
  version?: string;
}

/**
 * Connects to the upstream MCP server and pipes JSON-RPC messages both ways.
 */
export class NarrowbandProxy {
  private upstream: Upstream | null = null;
  private pending = new Map<string | number, PendingRequest>();
  private internal = new Map<string, (msg: JsonRpcMessage) => void>();
  private internalSeq = 0;
  private bannerShown = false;
  /** Every allowed tool, slimmed. Only kept when on-demand loading is on. */
  private catalog: Tool[] | null = null;

  constructor(private readonly options: ProxyOptions) {}

  start(): Promise<number> {
    return new Promise((resolve) => {
      const { url, headers, command, args } = this.options;
      const target: UpstreamTarget = url ? { url, headers } : { command: command ?? "", args: args ?? [] };
      this.upstream = connectUpstream(
        target,
        { onLine: (line) => this.handleChildLine(line), onClose: resolve },
        { forwardStderr: true }
      );

      const clientRl = createInterface({ input: process.stdin, crlfDelay: Infinity });
      clientRl.on("line", (line) => {
        if (line.trim()) this.handleClientLine(line);
      });
      // readline "close" also covers input that ends without a trailing newline
      clientRl.on("close", () => {
        setImmediate(() => this.upstream?.end());
      });
    });
  }

  private track(id: string | number, req: PendingRequest): void {
    if (this.pending.size >= MAX_PENDING) {
      const oldest = this.pending.keys().next().value;
      if (oldest !== undefined) this.pending.delete(oldest);
    }
    this.pending.set(id, req);
  }

  private printBanner(totalTools: number, keptTools: number, before: number, after: number, partial: boolean): void {
    if (this.options.quiet || this.bannerShown) return;
    this.bannerShown = true;
    const pct = before > 0 ? Math.round(((before - after) / before) * 100) : 0;
    const ver = this.options.version ? ` ${this.options.version}` : "";
    const mode = this.options.dryRun ? " (dry-run: not applied)" : "";
    const more = partial ? " (first page)" : "";
    process.stderr.write(
      `narrowband${ver} [${this.options.serverName}]: ${keptTools}/${totalTools} tools${more}, definitions ${before.toLocaleString(
        "en-US"
      )} -> ${after.toLocaleString("en-US")} approx. tokens (-${pct}%)${mode}\n`
    );
  }

  private handleClientLine(line: string): void {
    let parsed: unknown;
    try { parsed = JSON.parse(line); } catch { this.writeToChild(line); return; }

    if (Array.isArray(parsed)) {
      const hasCall = parsed.some(
        (m) => m && typeof m === "object" && (m as { method?: unknown }).method === "tools/call"
      );
      if (hasCall) {
        process.stdout.write(JSON.stringify({
          jsonrpc: "2.0", id: null,
          error: { code: -32600, message: "JSON-RPC batches containing tools/call are not supported by narrowband." },
        }) + "\n");
        return;
      }
      this.writeToChild(line);
      return;
    }
    const msg = parsed as JsonRpcMessage;

    if (msg.method === "notifications/cancelled" && msg.params) {
      const reqId = msg.params.requestId;
      if (typeof reqId === "string" || typeof reqId === "number") {
        this.pending.delete(reqId);
      }
      this.writeToChild(line);
      return;
    }

    if (this.lazy && msg.method === "tools/call" && msg.id !== undefined && msg.id !== null) {
      if (msg.params?.name === FIND_TOOL) {
        void this.answerFind(msg);
        return;
      }
      if (msg.params?.name === CALL_TOOL) {
        const call = unpackCall(msg.params.arguments);
        if (!call) {
          this.replyError(msg.id, `${CALL_TOOL} needs {"name": "<tool>", "arguments": {...}}.`);
          return;
        }
        msg.params = { ...msg.params, name: call.name, arguments: call.arguments };
        line = JSON.stringify(msg);
      }
    }

    if (msg.method === "tools/call" && msg.params && typeof msg.params.name === "string") {
      const toolName = msg.params.name;
      if (!isToolAllowed(toolName, this.options.config)) {
        if (msg.id !== undefined && msg.id !== null) {
          this.replyError(
            msg.id,
            `Tool "${toolName}" is disabled by narrowband config for server "${this.options.serverName}".`
          );
        }
        return;
      }
    }

    if (msg.id !== undefined && msg.id !== null && typeof msg.method === "string") {
      const toolName =
        msg.method === "tools/call" && msg.params && typeof msg.params.name === "string"
          ? msg.params.name
          : undefined;
      this.track(msg.id, { method: msg.method, toolName });
    }

    this.writeToChild(line);
  }

  private get lazy(): boolean {
    return this.options.config.lazy && !this.options.dryRun;
  }

  private reply(body: Record<string, unknown>): void {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...body }) + "\n");
  }

  private replyError(id: string | number, message: string): void {
    this.reply({ id, error: { code: -32602, message } });
  }

  private request(method: string, params: Record<string, unknown>): Promise<JsonRpcMessage> {
    return new Promise((resolve) => {
      const id = `narrowband-${++this.internalSeq}`;
      this.internal.set(id, resolve);
      this.writeToChild(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
    });
  }

  /** Follows nextCursor so on-demand loading knows about every tool. */
  private async collectTools(first?: Record<string, unknown>): Promise<Tool[]> {
    let page = first ?? (await this.request("tools/list", {})).result;
    const tools: Tool[] = [];
    for (let i = 0; page && i < 100; i++) {
      if (Array.isArray(page.tools)) tools.push(...(page.tools as Tool[]));
      if (typeof page.nextCursor !== "string") break;
      page = (await this.request("tools/list", { cursor: page.nextCursor })).result;
    }
    return tools;
  }

  private async answerFind(msg: JsonRpcMessage): Promise<void> {
    try {
      this.catalog ??= slimToolsList({ tools: await this.collectTools() }, this.options.config).result
        .tools as Tool[];
      const args = msg.params?.arguments as { query?: unknown } | undefined;
      const result = findToolsResult(this.catalog, String(args?.query ?? ""));
      // Looked-up definitions cost tokens too, so they count against the savings.
      this.log({ method: "tools/call", tool: FIND_TOOL, before: 0, after: estimateJsonTokens(result) });
      this.reply({ id: msg.id, result });
    } catch (err) {
      this.replyError(msg.id as string | number, err instanceof Error ? err.message : String(err));
    }
  }

  private async answerLazyList(msg: JsonRpcMessage): Promise<void> {
    try {
      const all = await this.collectTools(msg.result);
      const { result, totalTools, keptTools } = slimToolsList({ tools: all }, this.options.config);
      this.catalog = result.tools as Tool[];
      const listed = { jsonrpc: "2.0", id: msg.id, result: { tools: metaTools(this.catalog) } };
      const before = estimateJsonTokens(modelView(all));
      const after = estimateJsonTokens(modelView(listed.result.tools));
      this.log({ method: "tools/list", tool: null, before, after, items: totalTools, kept: keptTools });
      this.printBanner(totalTools, keptTools, before, after, false);
      process.stdout.write(JSON.stringify(listed) + "\n");
    } catch (err) {
      process.stderr.write(`narrowband: on-demand loading failed: ${err instanceof Error ? err.message : String(err)}\n`);
      process.stdout.write(JSON.stringify(msg) + "\n");
    }
  }

  private log(entry: Omit<SavingsLogEntry, "ts" | "server">): void {
    appendSavingsLog(
      {
        ts: new Date().toISOString(),
        server: this.options.serverName,
        ...entry,
        ...(this.options.dryRun ? { dryRun: true } : {}),
      },
      this.options.logPath
    );
  }

  private handleChildLine(line: string): void {
    let msg: JsonRpcMessage;
    try {
      msg = JSON.parse(line) as JsonRpcMessage;
    } catch {
      process.stdout.write(line + "\n");
      return;
    }

    if (msg.method === "notifications/tools/list_changed") this.catalog = null;

    if (typeof msg.id === "string" && !msg.method) {
      const waiter = this.internal.get(msg.id);
      if (waiter) {
        this.internal.delete(msg.id);
        waiter(msg);
        return;
      }
    }

    // A server-initiated request reuses the id space; it is not a response.
    if (msg.id === undefined || msg.id === null || msg.method || !msg.result || msg.error) {
      process.stdout.write(line + "\n");
      return;
    }

    const req = this.pending.get(msg.id);
    if (!req) {
      process.stdout.write(line + "\n");
      return;
    }
    this.pending.delete(msg.id);

    if (req.method === "tools/list") {
      if (this.lazy) {
        void this.answerLazyList(msg);
        return;
      }
      try {
        const before = estimateJsonTokens(modelView(msg.result.tools));
        const { result, totalTools, keptTools } = slimToolsList(
          msg.result,
          this.options.config
        );
        const transformed = { ...msg, result };
        const after = estimateJsonTokens(modelView(result.tools));

        this.log({ method: "tools/list", tool: null, before, after, items: totalTools, kept: keptTools });
        this.printBanner(totalTools, keptTools, before, after, typeof msg.result.nextCursor === "string");

        process.stdout.write(
          (this.options.dryRun ? line : JSON.stringify(transformed)) + "\n"
        );
        return;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        process.stderr.write(`narrowband: slim transform failed: ${errMsg}\n`);
        process.stdout.write(line + "\n");
        return;
      }
    }

    if (req.method === "tools/call" && req.toolName) {
      try {
        const before = estimateJsonTokens(msg);
        const { result, truncated } = boundToolResult(
          msg.result,
          req.toolName,
          this.options.config
        );
        const transformed = { ...msg, result };
        const after = truncated ? estimateJsonTokens(transformed) : before;

        this.log({ method: "tools/call", tool: req.toolName, before, after, truncated });

        process.stdout.write(
          (this.options.dryRun || !truncated ? line : JSON.stringify(transformed)) + "\n"
        );
        return;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        process.stderr.write(`narrowband: bound transform failed: ${errMsg}\n`);
        process.stdout.write(line + "\n");
        return;
      }
    }

    process.stdout.write(line + "\n");
  }

  private writeToChild(line: string): void {
    this.upstream?.send(line);
  }

  kill(): void {
    this.upstream?.kill();
  }
}
