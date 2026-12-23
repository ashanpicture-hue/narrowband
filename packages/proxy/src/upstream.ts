import { createInterface } from "node:readline";
import { spawnChild } from "./spawn.js";

/**
 * The MCP server narrowband sits in front of: a local child process (stdio) or a
 * remote server (Streamable HTTP). Both exchange one JSON-RPC message per line.
 */
export interface Upstream {
  send(line: string): void;
  /** The client went away: finish what is in flight, then close. */
  end(): void;
  /** Stop immediately. */
  kill(): void;
}

export interface UpstreamHandlers {
  onLine(line: string): void;
  /** Called exactly once, when the upstream is gone. */
  onClose(code: number): void;
}

export type UpstreamTarget =
  | { command: string; args: string[]; env?: Record<string, string> }
  | { url: string; headers?: Record<string, string> };

export function connectUpstream(
  target: UpstreamTarget,
  handlers: UpstreamHandlers,
  opts: { forwardStderr?: boolean } = {}
): Upstream {
  return "url" in target
    ? connectHttp(target.url, target.headers ?? {}, handlers)
    : connectStdio(target, handlers, opts.forwardStderr ?? false);
}

function connectStdio(
  target: { command: string; args: string[]; env?: Record<string, string> },
  handlers: UpstreamHandlers,
  forwardStderr: boolean
): Upstream {
  const child = spawnChild(target.command, target.args, {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, ...target.env },
  });
  let closed = false;
  const close = (code: number): void => {
    if (closed) return;
    closed = true;
    handlers.onClose(code);
  };

  child.stdin?.on("error", () => { /* EPIPE: child already exited */ });
  child.stderr?.on("data", (chunk: Buffer) => {
    // Always drain so the pipe never blocks the server.
    if (forwardStderr) process.stderr.write(chunk);
  });

  const rl = createInterface({ input: child.stdout!, crlfDelay: Infinity });
  let drained = false;
  rl.once("close", () => { drained = true; });
  rl.on("line", (line) => {
    if (line.trim()) handlers.onLine(line);
  });

  child.on("error", (err) => {
    process.stderr.write(`narrowband: failed to spawn "${target.command}": ${err.message}\n`);
    close(1);
  });
  child.on("exit", (code) => {
    // Let buffered stdout lines drain before reporting the exit code.
    if (drained) return close(code ?? 0);
    rl.once("close", () => close(code ?? 0));
    setTimeout(() => close(code ?? 0), 1000).unref();
  });

  return {
    send(line) {
      if (child.stdin && !child.stdin.destroyed) child.stdin.write(line + "\n");
    },
    end() {
      if (child.stdin && !child.stdin.destroyed) child.stdin.end();
      setTimeout(() => {
        if (!child.killed) child.kill("SIGKILL");
      }, 5000).unref();
    },
    kill() {
      try {
        child.kill();
      } catch {
        // already gone
      }
    },
  };
}

interface Outgoing {
  id?: string | number | null;
  method?: string;
}

const DRAIN_MS = 10_000;

/**
 * Streamable HTTP client transport. Static headers only: servers that need an
 * interactive OAuth login are not supported. Redirects are refused so that
 * credentials in custom headers are never forwarded to another host.
 */
function connectHttp(url: string, headers: Record<string, string>, handlers: UpstreamHandlers): Upstream {
  const abort = new AbortController();
  let sessionId: string | undefined;
  let protocolVersion: string | undefined;
  let closed = false;
  let listening = false;
  /** Messages wait here until initialize (and notifications) have been accepted. */
  let gate: Promise<void> = Promise.resolve();
  const inFlight = new Set<Promise<void>>();

  const baseHeaders = (): Record<string, string> => ({
    ...headers,
    ...(sessionId ? { "Mcp-Session-Id": sessionId } : {}),
    ...(protocolVersion ? { "MCP-Protocol-Version": protocolVersion } : {}),
  });

  const emit = (data: string): void => {
    if (closed) return;
    let msg: { result?: { protocolVersion?: unknown } };
    try {
      msg = JSON.parse(data) as typeof msg;
    } catch {
      return; // not JSON-RPC (for example a keep-alive)
    }
    if (typeof msg.result?.protocolVersion === "string") protocolVersion = msg.result.protocolVersion;
    handlers.onLine(JSON.stringify(msg));
  };

  async function readEvents(body: ReadableStream<Uint8Array>, onData: (data: string) => void): Promise<void> {
    const decoder = new TextDecoder();
    let buffer = "";
    let data: string[] = [];
    for await (const chunk of body) {
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split(/\r\n|\r|\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (line === "") {
          if (data.length > 0) onData(data.join("\n"));
          data = [];
        } else if (line.startsWith("data:")) {
          data.push(line.slice(5).replace(/^ /, ""));
        }
      }
    }
    if (buffer.startsWith("data:")) data.push(buffer.slice(5).replace(/^ /, ""));
    if (data.length > 0) onData(data.join("\n"));
  }

  function fail(msg: Outgoing, reason: string): void {
    process.stderr.write(`narrowband: ${url}: ${reason}\n`);
    if (msg.id === undefined || msg.id === null || !msg.method) return;
    emit(JSON.stringify({ jsonrpc: "2.0", id: msg.id, error: { code: -32000, message: `narrowband: ${reason}` } }));
  }

  /** Server-initiated messages (list_changed, progress, ...). Optional in the spec. */
  async function listen(): Promise<void> {
    try {
      const res = await fetch(url, {
        headers: { ...baseHeaders(), Accept: "text/event-stream" },
        redirect: "error",
        signal: abort.signal,
      });
      if (res.ok && res.body && res.headers.get("content-type")?.includes("text/event-stream")) {
        await readEvents(res.body, emit);
      } else {
        await res.body?.cancel();
      }
    } catch {
      // The server does not offer this stream, or we are closing.
    }
  }

  async function post(line: string, msg: Outgoing, accepted: () => void): Promise<void> {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          ...baseHeaders(),
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: line,
        redirect: "error",
        signal: abort.signal,
      });
      sessionId = res.headers.get("mcp-session-id") ?? sessionId;

      if (!res.ok) {
        await res.body?.cancel();
        const hint =
          res.status === 401 || res.status === 403
            ? " (pass credentials with --header; interactive OAuth logins are not supported)"
            : res.status === 404 && sessionId
              ? " (session expired; restart the client)"
              : "";
        fail(msg, `server answered HTTP ${res.status}${hint}`);
        return;
      }

      const type = res.headers.get("content-type") ?? "";
      let answered = false;
      const deliver = (data: string): void => {
        try {
          const reply = JSON.parse(data) as Outgoing;
          if (reply.id === msg.id && !reply.method) answered = true;
        } catch {
          return;
        }
        emit(data);
      };

      if (type.includes("text/event-stream") && res.body) {
        accepted();
        await readEvents(res.body, deliver);
      } else {
        const text = (await res.text()).trim();
        if (text) {
          const parsed: unknown = JSON.parse(text);
          for (const item of Array.isArray(parsed) ? parsed : [parsed]) deliver(JSON.stringify(item));
        }
      }

      if (!answered && msg.id !== undefined && msg.id !== null && msg.method) {
        fail(msg, "server closed the response without answering");
      }
      if (msg.method === "notifications/initialized" && !listening) {
        listening = true;
        void listen();
      }
    } catch (err) {
      if (abort.signal.aborted) return;
      const cause = (err as { cause?: { message?: string } }).cause?.message;
      fail(msg, `request failed: ${cause ?? (err instanceof Error ? err.message : String(err))}`);
    }
  }

  function close(code: number): void {
    if (closed) return;
    closed = true;
    abort.abort();
    handlers.onClose(code);
  }

  return {
    send(line) {
      if (closed) return;
      let msg: Outgoing = {};
      try {
        msg = JSON.parse(line) as Outgoing;
      } catch {
        return;
      }
      let release = (): void => {};
      const released = new Promise<void>((r) => { release = r; });
      const run = gate.then(() => post(line, msg, release)).finally(release);
      // Initialize and notifications must land before anything sent after them.
      if (msg.method === "initialize" || msg.method?.startsWith("notifications/")) {
        gate = msg.method === "initialize" ? released : run;
      }
      inFlight.add(run);
      void run.finally(() => inFlight.delete(run));
    },
    end() {
      const drain = new Promise<void>((r) => setTimeout(r, DRAIN_MS).unref());
      void Promise.race([Promise.allSettled([...inFlight]), drain]).then(async () => {
        if (sessionId) {
          try {
            await fetch(url, {
              method: "DELETE",
              headers: baseHeaders(),
              redirect: "error",
              signal: AbortSignal.timeout(2000),
            });
          } catch {
            // best effort
          }
        }
        close(0);
      });
    },
    kill() {
      close(0);
    },
  };
}
