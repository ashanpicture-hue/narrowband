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

/**
 * Formats a human-readable savings report from savings.jsonl.
 */
export function formatReport(options: {
  logPath?: string;
  since?: string;
  pricePerMillion?: number;
  turnsPerDay?: number;
  json?: boolean;
}): string {
  const logPath = options.logPath ?? getDefaultLogPath();
  if (!existsSync(logPath)) {
    return `No savings log found at ${logPath}. Run narrowband with an MCP server first.`;
  }

  const cutoffMs = parseSinceMs(options.since);
  const price = options.pricePerMillion ?? 3.0;
  const turnsPerDay = options.turnsPerDay ?? 50;
  const lines = readFileSync(logPath, "utf8").split(/\r?\n/).filter(Boolean);

  const byServer = new Map<string, { before: number; after: number; calls: number }>();
  let totalBefore = 0;
  let totalAfter = 0;
  let perTurnTaxSaved = 0;

  for (const line of lines) {
    try {
      const entry = JSON.parse(line) as SavingsLogEntry;
      if (cutoffMs !== null && Date.parse(entry.ts) < cutoffMs) {
        continue;
      }
      totalBefore += entry.before;
      totalAfter += entry.after;
      if (entry.method === "tools/list") {
        perTurnTaxSaved += Math.max(0, entry.before - entry.after);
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
    return "No matching entries in savings log.";
  }

  const rows: string[] = [
    "server           calls    before     after   saved",
    "--------------------------------------------------",
  ];
  for (const [server, stats] of byServer.entries()) {
    const pct = stats.before > 0 ? Math.round(((stats.before - stats.after) / stats.before) * 100) : 0;
    rows.push(
      `${server.padEnd(16)} ${String(stats.calls).padStart(5)} ${stats.before
        .toLocaleString("en-US")
        .padStart(9)} ${stats.after.toLocaleString("en-US").padStart(9)} ${String(pct + "%").padStart(7)}`
    );
  }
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
        perTurnTaxSaved,
        estimatedUsd: Number(savedUsd.toFixed(4)),
        servers: Object.fromEntries(byServer),
      },
      null,
      2
    );
  }

  rows.push("--------------------------------------------------");
  rows.push(
    `${"total".padEnd(16)} ${"".padStart(5)} ${totalBefore
      .toLocaleString("en-US")
      .padStart(9)} ${totalAfter.toLocaleString("en-US").padStart(9)} ${String(totalPct + "%").padStart(7)}`
  );
  rows.push("");
  rows.push(
    `Estimated savings: ${savedTokens.toLocaleString("en-US")} approx. tokens (~$${savedUsd.toFixed(4)} at $${price.toFixed(2)}/1M tokens)`
  );
  if (perTurnTaxSaved > 0) {
    const monthlyTokens = perTurnTaxSaved * turnsPerDay * 30;
    const monthlyUsd = (monthlyTokens / 1_000_000) * price;
    rows.push(
      `Per-turn tax saved (tools/list): ${perTurnTaxSaved.toLocaleString("en-US")} approx. tokens/turn (~${monthlyTokens.toLocaleString("en-US")} tokens / ~$${monthlyUsd.toFixed(2)}/mo at ${turnsPerDay} turns/day)`
    );
  }
  if (savedTokens > 0) {
    rows.push(
      `Narrowband saved ~${savedTokens.toLocaleString("en-US")} approx. tokens (~$${savedUsd.toFixed(2)}). Pro unlocks progressive disclosure, result pagination, and tool-definition pinning.`
    );
  }

  return rows.join("\n");
}
