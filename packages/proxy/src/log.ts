import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export interface SavingsLogEntry {
  ts: string;
  server: string;
  method: "tools/list" | "tools/call";
  tool: string | null;
  before: number;
  after: number;
  items?: number;
  kept?: number;
  truncated?: boolean;
  /** True when the proxy ran with --dry-run: the savings were measured but not applied. */
  dryRun?: boolean;
}

export function getDefaultLogPath(): string {
  return join(homedir(), ".narrowband", "savings.jsonl");
}

const MAX_LOG_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Appends a single savings record to the JSONL log file, rotating at 5 MB.
 */
export function appendSavingsLog(entry: SavingsLogEntry, logPath = getDefaultLogPath()): void {
  try {
    mkdirSync(dirname(logPath), { recursive: true, mode: 0o700 });
    if (existsSync(logPath) && statSync(logPath).size >= MAX_LOG_BYTES) {
      renameSync(logPath, `${logPath}.1`);
    }
    appendFileSync(logPath, JSON.stringify(entry) + "\n", { encoding: "utf8", mode: 0o600 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`narrowband: failed to write savings log (${logPath}): ${msg}\n`);
  }
}

export function parseSinceMs(since?: string): number | null {
  if (!since) return null;
  const match = since.match(/^(\d+)([dhms])$/i);
  if (!match) return null;
  const n = Number(match[1]);
  const unit = match[2].toLowerCase();
  const mult =
    unit === "d" ? 86400_000 : unit === "h" ? 3600_000 : unit === "m" ? 60_000 : 1000;
  return Date.now() - n * mult;
}

const fmt = (n: number): string => n.toLocaleString("en-US");

/**
 * Formats a human-readable savings report from savings.jsonl.
 *
 * Totals sum every logged event (what actually flowed through the proxy). The
 * "per turn" figure uses only the most recent tools/list per server, so restarting
 * a client 40 times does not multiply the tool-definition saving by 40.
 */
export function formatReport(options: {
  logPath?: string;
  since?: string;
  pricePerMillion?: number;
  turnsPerDay?: number;
  json?: boolean;
  includeDryRun?: boolean;
}): string {
  const logPath = options.logPath ?? getDefaultLogPath();
  if (!existsSync(logPath)) {
    return `No savings log found at ${logPath}. Run narrowband with an MCP server first.`;
  }

  if (options.since && parseSinceMs(options.since) === null) {
    return `Invalid --since "${options.since}": use a number plus d, h, m or s (for example 7d or 12h).`;
  }

  const cutoffMs = parseSinceMs(options.since);
  const price = options.pricePerMillion ?? 3.0;
  const turnsPerDay = options.turnsPerDay ?? 50;
  const lines = readFileSync(logPath, "utf8").split(/\r?\n/).filter(Boolean);

  const byServer = new Map<string, { before: number; after: number; calls: number }>();
  const latestList = new Map<string, { before: number; after: number }>();
  let totalBefore = 0;
  let totalAfter = 0;
  let dryRunSkipped = 0;

  for (const line of lines) {
    try {
      const entry = JSON.parse(line) as SavingsLogEntry;
      if (cutoffMs !== null && Date.parse(entry.ts) < cutoffMs) {
        continue;
      }
      if (entry.dryRun && !options.includeDryRun) {
        dryRunSkipped++;
        continue;
      }
      totalBefore += entry.before;
      totalAfter += entry.after;
      if (entry.method === "tools/list") {
        latestList.set(entry.server, { before: entry.before, after: entry.after });
      }
      const cur = byServer.get(entry.server) ?? { before: 0, after: 0, calls: 0 };
      cur.before += entry.before;
      cur.after += entry.after;
      cur.calls += 1;
      byServer.set(entry.server, cur);
    } catch {
      // Skip malformed lines
    }
  }

  if (byServer.size === 0) {
    return dryRunSkipped > 0
      ? `No applied entries in savings log (${dryRunSkipped} dry-run entries skipped; use --include-dry-run to count them).`
      : "No matching entries in savings log.";
  }

  let perTurnBefore = 0;
  let perTurnAfter = 0;
  for (const v of latestList.values()) {
    perTurnBefore += v.before;
    perTurnAfter += v.after;
  }
  const perTurnTaxSaved = Math.max(0, perTurnBefore - perTurnAfter);

  const totalPct = totalBefore > 0 ? Math.round(((totalBefore - totalAfter) / totalBefore) * 100) : 0;
  const savedTokens = Math.max(0, totalBefore - totalAfter);
  const savedUsd = (savedTokens / 1_000_000) * price;

  if (options.json) {
    return JSON.stringify(
      {
        totalBefore,
        totalAfter,
        savedTokens,
        savedPct: totalPct,
        perTurnBefore,
        perTurnAfter,
        perTurnTaxSaved,
        estimatedUsd: Number(savedUsd.toFixed(4)),
        dryRunSkipped,
        servers: Object.fromEntries(byServer),
      },
      null,
      2
    );
  }

  const rows: string[] = [
    "server           calls    before     after   saved",
    "--------------------------------------------------",
  ];
  for (const [server, stats] of byServer.entries()) {
    const pct = stats.before > 0 ? Math.round(((stats.before - stats.after) / stats.before) * 100) : 0;
    rows.push(
      `${server.padEnd(16)} ${String(stats.calls).padStart(5)} ${fmt(stats.before).padStart(9)} ${fmt(
        stats.after
      ).padStart(9)} ${String(pct + "%").padStart(7)}`
    );
  }
  rows.push("--------------------------------------------------");
  rows.push(
    `${"total".padEnd(16)} ${"".padStart(5)} ${fmt(totalBefore).padStart(9)} ${fmt(totalAfter).padStart(
      9
    )} ${String(totalPct + "%").padStart(7)}`
  );
  rows.push("");
  rows.push(
    `Estimated savings: ${fmt(savedTokens)} approx. tokens (~$${savedUsd.toFixed(4)} at $${price.toFixed(2)}/1M tokens)`
  );
  if (perTurnTaxSaved > 0) {
    const monthlyTokens = perTurnTaxSaved * turnsPerDay * 30;
    const monthlyUsd = (monthlyTokens / 1_000_000) * price;
    rows.push(
      `Tool definitions (latest session): ${fmt(perTurnBefore)} -> ${fmt(perTurnAfter)} approx. tokens per turn (saves ${fmt(perTurnTaxSaved)})`
    );
    rows.push(
      `If your client resends them every turn: ~${fmt(monthlyTokens)} tokens / ~$${monthlyUsd.toFixed(2)} per month at ${turnsPerDay} turns/day`
    );
  }
  if (dryRunSkipped > 0) {
    rows.push(`(${dryRunSkipped} dry-run entries excluded; use --include-dry-run to count them)`);
  }

  return rows.join("\n");
}
