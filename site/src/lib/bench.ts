import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface BenchRow {
  server: string;
  tools: string;
  before: string;
  after: string;
  saved: string;
  isTotal?: boolean;
}

export function loadBenchResults(): { rows: BenchRow[]; isPlaceholder: boolean } {
  const resultsPath = resolve(process.cwd(), "../bench/results.md");
  if (!existsSync(resultsPath)) {
    return {
      isPlaceholder: true,
      rows: [
        {
          server: "placeholder (run pnpm bench)",
          tools: "—",
          before: "—",
          after: "—",
          saved: "—",
          isTotal: true,
        },
      ],
    };
  }

  const content = readFileSync(resultsPath, "utf8");
  const lines = content.split(/\r?\n/);
  const rows: BenchRow[] = [];

  for (const line of lines) {
    if (!line.startsWith("|")) continue;
    if (line.includes("| server |") || line.includes("|---|")) continue;
    const cells = line
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim().replace(/\*\*/g, ""));
    if (cells.length >= 5) {
      rows.push({
        server: cells[0],
        tools: cells[1],
        before: cells[2],
        after: cells[3],
        saved: cells[4],
        isTotal: cells[0].toLowerCase() === "total",
      });
    }
  }

  if (rows.length === 0) {
    return {
      isPlaceholder: true,
      rows: [
        {
          server: "placeholder (run pnpm bench)",
          tools: "—",
          before: "—",
          after: "—",
          saved: "—",
          isTotal: true,
        },
      ],
    };
  }

  return { rows, isPlaceholder: false };
}
