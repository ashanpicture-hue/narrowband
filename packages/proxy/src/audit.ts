import type { ResolvedServerConfig } from "./config.js";
import { metaTools, type Tool } from "./lazy.js";
import { slimToolsList } from "./slim.js";
import { countJsonTokens, modelView } from "./tokens.js";
import { connectUpstream, type Upstream, type UpstreamTarget } from "./upstream.js";

export interface ToolCost {
  name: string;
  before: number;
  after: number;
}

export interface ServerMeasurement {
  tools: number;
  kept: number;
  before: number;
  after: number;
  /** Upfront tokens with on-demand loading (--lazy). */
  lazy: number;
  pages: number;
  heaviest: ToolCost[];
}

export interface MeasureOptions {
  env?: Record<string, string>;
  /** Measure a remote Streamable HTTP server instead of spawning a command. */
  url?: string;
  headers?: Record<string, string>;
  timeoutMs: number;
  config: ResolvedServerConfig;
  clientVersion: string;
}

interface RpcMessage {
  id?: number | string | null;
  result?: Record<string, unknown>;
  error?: { message?: string };
}

const MAX_PAGES = 100;

const count = (tools: unknown): number => countJsonTokens(modelView(tools));

/**
 * Connects to an MCP server, lists every tool (following nextCursor pagination)
 * and measures the tool-definition tokens before and after slimming.
 */
export function measureServer(
  name: string,
  command: string,
  args: string[],
  opts: MeasureOptions
): Promise<ServerMeasurement> {
  return new Promise((resolvePromise, rejectPromise) => {
    let settled = false;
    let nextId = 1;
    const waiting = new Map<number, (m: RpcMessage) => void>();
    let upstream: Upstream | undefined;

    const timer = setTimeout(
      () =>
        finish(() =>
          rejectPromise(new Error(`timeout after ${Math.round(opts.timeoutMs / 1000)}s waiting for ${name}`))
        ),
      opts.timeoutMs
    );

    function finish(done: () => void): void {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      upstream?.kill();
      done();
    }

    const target: UpstreamTarget = opts.url
      ? { url: opts.url, headers: opts.headers }
      : { command, args, env: opts.env };
    upstream = connectUpstream(target, {
      onLine(line) {
        try {
          const msg = JSON.parse(line) as RpcMessage;
          if (typeof msg.id === "number") {
            const waiter = waiting.get(msg.id);
            if (waiter) {
              waiting.delete(msg.id);
              waiter(msg);
            }
          }
        } catch {
          // ignore non-JSON output
        }
      },
      onClose(code) {
        finish(() => rejectPromise(new Error(`server exited early (code ${code})`)));
      },
    });

    const send = (obj: unknown): void => {
      upstream?.send(JSON.stringify(obj));
    };
    const request = (method: string, params: Record<string, unknown>): Promise<RpcMessage> =>
      new Promise((res) => {
        const id = nextId++;
        waiting.set(id, res);
        send({ jsonrpc: "2.0", id, method, params });
      });

    void (async () => {
      const init = await request("initialize", {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "narrowband-audit", version: opts.clientVersion },
      });
      if (init.error || !init.result) {
        throw new Error(`initialize failed: ${init.error?.message ?? "no result"}`);
      }
      send({ jsonrpc: "2.0", method: "notifications/initialized" });

      const allTools: Record<string, unknown>[] = [];
      let cursor: string | undefined;
      let pages = 0;
      do {
        const res = await request("tools/list", cursor ? { cursor } : {});
        if (res.error || !res.result) {
          throw new Error(`tools/list failed: ${res.error?.message ?? "no result"}`);
        }
        pages++;
        if (Array.isArray(res.result.tools)) {
          allTools.push(...(res.result.tools as Record<string, unknown>[]));
        }
        cursor = typeof res.result.nextCursor === "string" ? res.result.nextCursor : undefined;
      } while (cursor && pages < MAX_PAGES);

      const raw = { tools: allTools };
      const slimmed = slimToolsList(raw, opts.config);
      const slimByName = new Map<string, unknown>();
      for (const t of slimmed.result.tools as Record<string, unknown>[]) {
        slimByName.set(String(t.name), t);
      }
      const costs: ToolCost[] = allTools.map((t) => {
        const key = String(t.name);
        const s = slimByName.get(key);
        return { name: key, before: count([t]), after: s === undefined ? 0 : count([s]) };
      });
      costs.sort((a, b) => b.before - a.before);

      const measurement: ServerMeasurement = {
        tools: slimmed.totalTools,
        kept: slimmed.keptTools,
        before: count(allTools),
        after: count(slimmed.result.tools),
        lazy: count(metaTools(slimmed.result.tools as Tool[])),
        pages,
        heaviest: costs.slice(0, 5),
      };
      finish(() => resolvePromise(measurement));
    })().catch((err: unknown) => finish(() => rejectPromise(err instanceof Error ? err : new Error(String(err)))));
  });
}

export interface AuditRow {
  name: string;
  status: "ok" | "error" | "skipped";
  tools?: number;
  kept?: number;
  before?: number;
  after?: number;
  lazy?: number;
  heaviest?: ToolCost[];
  note?: string;
}

const fmt = (n: number): string => n.toLocaleString("en-US");

export function summarizeAudit(rows: AuditRow[], maxTokens?: number): {
  totalBefore: number;
  totalAfter: number;
  totalPct: number;
  okCount: number;
  maxTokens?: number;
  overBudget: boolean;
} {
  let totalBefore = 0;
  let totalAfter = 0;
  let okCount = 0;
  for (const r of rows) {
    if (r.status !== "ok") continue;
    okCount++;
    totalBefore += r.before ?? 0;
    totalAfter += r.after ?? 0;
  }
  const totalPct = totalBefore > 0 ? Math.round(((totalBefore - totalAfter) / totalBefore) * 100) : 0;
  return {
    totalBefore,
    totalAfter,
    totalPct,
    okCount,
    ...(maxTokens === undefined ? {} : { maxTokens }),
    overBudget: maxTokens !== undefined && totalBefore > maxTokens,
  };
}

export function formatAuditTable(rows: AuditRow[]): string {
  const w = Math.max(16, ...rows.map((r) => r.name.length + 1));
  const rule = "-".repeat(w + 34);
  const out: string[] = [`${"server".padEnd(w)}tools    before     after   saved`, rule];
  for (const r of rows) {
    if (r.status === "ok") {
      const pct = (r.before ?? 0) > 0 ? Math.round((((r.before ?? 0) - (r.after ?? 0)) / (r.before ?? 0)) * 100) : 0;
      out.push(
        `${r.name.padEnd(w)}${String(r.tools).padStart(5)} ${fmt(r.before ?? 0).padStart(9)} ${fmt(
          r.after ?? 0
        ).padStart(9)} ${String(pct + "%").padStart(7)}`
      );
    } else {
      const tag = r.status === "skipped" ? "skip" : "err ";
      out.push(`${r.name.padEnd(w)}  ${tag}  (${r.note ?? "unknown"})`);
    }
  }
  const s = summarizeAudit(rows);
  out.push(rule);
  out.push(
    `${"total".padEnd(w)}     ${fmt(s.totalBefore).padStart(9)} ${fmt(s.totalAfter).padStart(9)} ${String(
      s.totalPct + "%"
    ).padStart(7)}`
  );
  return out.join("\n");
}

export function formatHeaviest(rows: AuditRow[]): string {
  const out: string[] = ["Heaviest tool definitions (approx. tokens, before -> after slimming):"];
  for (const r of rows) {
    if (r.status !== "ok" || !r.heaviest || r.heaviest.length === 0) continue;
    out.push(`  ${r.name}`);
    for (const t of r.heaviest) {
      out.push(`    ${t.name.padEnd(36)} ${fmt(t.before).padStart(7)} -> ${fmt(t.after).padStart(7)}`);
    }
  }
  return out.join("\n");
}

/** Tools at or above this many tokens (before slimming) are proposed for review. */
export const SUGGEST_DENY_THRESHOLD = 500;

/**
 * Draft narrowband.json: denies the heaviest tools (>= 500 tokens each) per server.
 * Denied tools disappear from the model's view, so this is a starting point to review.
 */
export function buildSuggestedConfig(rows: AuditRow[]): {
  defaults: { maxResponseTokens: number; descMaxChars: number };
  servers: Record<string, { deny: string[] }>;
} {
  const servers: Record<string, { deny: string[] }> = {};
  for (const r of rows) {
    if (r.status !== "ok" || !r.heaviest) continue;
    const heavy = r.heaviest.filter((t) => t.before >= SUGGEST_DENY_THRESHOLD).slice(0, 3);
    if (heavy.length > 0) {
      Object.defineProperty(servers, r.name, {
        value: { deny: heavy.map((t) => t.name) },
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
  }
  return { defaults: { maxResponseTokens: 2000, descMaxChars: 160 }, servers };
}

export function formatShare(totalBefore: number, totalAfter: number, serverCount: number, siteUrl: string): string {
  const pct = totalBefore > 0 ? Math.round(((totalBefore - totalAfter) / totalBefore) * 100) : 0;
  return [
    `My MCP setup burned ~${fmt(totalBefore)} tokens per turn on tool definitions across ${serverCount} server${
      serverCount === 1 ? "" : "s"
    }. Narrowband trims it to ~${fmt(totalAfter)} (-${pct}%).`,
    "Measure yours: npx @narrowband/proxy audit <your mcp.json>",
    `${siteUrl}/?utm_source=cli&utm_medium=share`,
  ].join("\n");
}
