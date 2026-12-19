import { spawnChild } from "./spawn.js";
export { spawnChild } from "./spawn.js";
import { createInterface } from "node:readline";
import type { ChildProcess } from "node:child_process";
import type { ResolvedServerConfig } from "./config.js";
import { isToolAllowed, slimToolsList } from "./slim.js";
import { boundToolResult } from "./bound.js";
import { estimateJsonTokens } from "./tokens.js";
import { appendSavingsLog } from "./log.js";

export { NarrowbandConfigSchema, resolveServerConfig } from "./config.js";
export { countJsonTokens, countTokens } from "./tokens.js";
export { slimToolsList, isToolAllowed } from "./slim.js";
export { boundToolResult } from "./bound.js";
export { measureServer } from "./audit.js";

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
  command: string;
  args: string[];
  config: ResolvedServerConfig;
  logPath?: string;
  dryRun?: boolean;
  /** Suppress the one-line startup summary on stderr. */
  quiet?: boolean;
  /** Shown in the startup summary. */
  version?: string;
}

/**
 * Spawns the child MCP server and pipes JSON-RPC messages both ways over stdio.
 */
export class NarrowbandProxy {
  private child: ChildProcess | null = null;
  private pending = new Map<string | number, PendingRequest>();
  private bannerShown = false;

  constructor(private readonly options: ProxyOptions) {}

  start(): Promise<number> {
    return new Promise((resolve) => {
      const child = spawnChild(this.options.command, this.options.args, {
        stdio: ["pipe", "pipe", "pipe"],
        env: process.env,
      });
      this.child = child;

      child.stdin?.on("error", () => { /* EPIPE: child already exited */ });

      child.stderr?.on("data", (chunk: Buffer) => {
        process.stderr.write(chunk);
      });

      const childRl = createInterface({ input: child.stdout!, crlfDelay: Infinity });
      let childRlClosed = false;
      childRl.once("close", () => { childRlClosed = true; });
      childRl.on("line", (line) => {
        if (!line.trim()) return;
        this.handleChildLine(line);
      });

      const clientRl = createInterface({ input: process.stdin, crlfDelay: Infinity });
      clientRl.on("line", (line) => {
        if (!line.trim()) return;
        this.handleClientLine(line);
      });

      process.stdin.on("end", () => {
        this.shutdownGracefully();
      });

      child.on("error", (err) => {
        process.stderr.write(
          `narrowband: failed to spawn "${this.options.command}": ${err.message}\n`
        );
        resolve(1);
      });

      child.on("exit", (code) => {
        // Let any buffered stdout lines drain before reporting the exit code.
        const done = () => resolve(code ?? 0);
        if (childRlClosed) {
          done();
          return;
        }
        childRl.once("close", done);
        setTimeout(done, 1000).unref();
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

    if (msg.method === "tools/call" && msg.params && typeof msg.params.name === "string") {
      const toolName = msg.params.name;
      if (!isToolAllowed(toolName, this.options.config)) {
        if (msg.id !== undefined && msg.id !== null) {
          const errResp = {
            jsonrpc: "2.0",
            id: msg.id,
            error: {
              code: -32602,
              message: `Tool "${toolName}" is disabled by narrowband config for server "${this.options.serverName}".`,
            },
          };
          process.stdout.write(JSON.stringify(errResp) + "\n");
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

  private handleChildLine(line: string): void {
    let msg: JsonRpcMessage;
    try {
      msg = JSON.parse(line) as JsonRpcMessage;
    } catch {
      process.stdout.write(line + "\n");
      return;
    }

    if (msg.id === undefined || msg.id === null || !msg.result || msg.error) {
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
      try {
        const before = estimateJsonTokens(msg);
        const { result, totalTools, keptTools } = slimToolsList(
          msg.result,
          this.options.config
        );
        const transformed = { ...msg, result };
        const after = estimateJsonTokens(transformed);

        appendSavingsLog(
          {
            ts: new Date().toISOString(),
            server: this.options.serverName,
            method: "tools/list",
            tool: null,
            before,
            after,
            items: totalTools,
            kept: keptTools,
            ...(this.options.dryRun ? { dryRun: true } : {}),
          },
          this.options.logPath
        );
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

        appendSavingsLog(
          {
            ts: new Date().toISOString(),
            server: this.options.serverName,
            method: "tools/call",
            tool: req.toolName,
            before,
            after,
            truncated,
            ...(this.options.dryRun ? { dryRun: true } : {}),
          },
          this.options.logPath
        );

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
    if (this.child?.stdin && !this.child.stdin.destroyed) {
      this.child.stdin.write(line + "\n");
    }
  }

  kill(): void {
    this.child?.kill();
  }

  private shutdownGracefully(): void {
    const child = this.child;
    if (!child) return;
    if (child.stdin && !child.stdin.destroyed) {
      child.stdin.end();
    }
    const timer = setTimeout(() => {
      if (!child.killed) {
        child.kill("SIGKILL");
      }
    }, 5000);
    timer.unref();
  }
}
