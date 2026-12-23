import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface BenchRow {
  server: string;
  tools: number;
  before: number;
  slimmed: number;
  saved: string;
  lazy: number;
  lazySaved: string;
  isTotal: boolean;
}

/** Reads bench/results.md so the site can only ever show measured numbers. */
export function loadBenchResults(): { rows: BenchRow[]; total: BenchRow; servers: BenchRow[] } {
  const resultsPath = resolve(process.cwd(), "../bench/results.md");
  if (!existsSync(resultsPath)) throw new Error("bench/results.md is missing: run pnpm bench first.");

  const num = (s: string): number => Number(s.replace(/,/g, ""));
  const rows: BenchRow[] = [];
  for (const line of readFileSync(resultsPath, "utf8").split(/\r?\n/)) {
    if (!line.startsWith("|") || line.startsWith("| server |") || line.startsWith("|---")) continue;
    const c = line.split("|").slice(1, -1).map((x) => x.trim().replace(/\*\*/g, ""));
    if (c.length < 8) continue;
    rows.push({
      server: c[0],
      tools: num(c[2]),
      before: num(c[3]),
      slimmed: num(c[4]),
      saved: c[5],
      lazy: num(c[6]),
      lazySaved: c[7],
      isTotal: c[0].toLowerCase() === "total",
    });
  }

  const total = rows.find((r) => r.isTotal);
  if (!total) throw new Error("bench/results.md has no total row: run pnpm bench again.");
  return { rows, total, servers: rows.filter((r) => !r.isTotal) };
}
