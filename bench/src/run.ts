import { spawnChild } from "@narrowband/proxy";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import {
  NarrowbandConfigSchema,
  countJsonTokens,
  resolveServerConfig,
  slimToolsList,
} from "@narrowband/proxy";

interface ServerTarget {
  name: string;
  command: string;
  args: string[];
}

interface BenchRow {
  server: string;
  tools: number;
  before: number;
  after: number;
  savedPct: number;
}

const TARGETS: ServerTarget[] = [
  {
    name: "filesystem",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-filesystem", resolve(import.meta.dirname, "../..")],
  },
];

function captureToolsList(target: ServerTarget, timeoutMs = 25000): Promise<Record<string, unknown>> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawnChild(target.command, target.args, {
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env },
      windowsHide: true,
    });

    child.stdin!.on("error", () => { /* EPIPE: child already exited */ });

    const timer = setTimeout(() => {
      child.kill();
      rejectPromise(new Error(`Timeout after ${timeoutMs}ms waiting for ${target.name}`));
    }, timeoutMs);

    const rl = createInterface({ input: child.stdout!, crlfDelay: Infinity });
    rl.on("line", (line) => {
      if (!line.trim()) return;
      try {
        const msg = JSON.parse(line) as { id?: number; result?: Record<string, unknown> };
        if (msg.id === 1) {
          child.stdin!.write(
            JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n"
          );
          child.stdin!.write(
            JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }) + "\n"
          );
        } else if (msg.id === 2 && msg.result) {
          clearTimeout(timer);
          child.kill();
          resolvePromise(msg.result);
        }
      } catch {
        // Ignore non-JSON lines
      }
    });

    child.on("error", (err) => {
      clearTimeout(timer);
      rejectPromise(err);
    });

    child.stdin!.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "narrowband-bench", version: "0.1.0" },
        },
      }) + "\n"
    );
  });
}

async function main(): Promise<void> {
  const rootConfig = NarrowbandConfigSchema.parse({});
  const rows: BenchRow[] = [];
  const skipped: string[] = [];

  for (const target of TARGETS) {
    try {
      const result = await captureToolsList(target);
      const cfg = resolveServerConfig(rootConfig, target.name);
      const before = countJsonTokens(result);
      const slimmed = slimToolsList(result, cfg);
      const after = countJsonTokens(slimmed.result);
      const savedPct = before > 0 ? Math.round(((before - after) / before) * 100) : 0;
      rows.push({
        server: target.name,
        tools: slimmed.totalTools,
        before,
        after,
        savedPct,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      skipped.push(`${target.name}: ${msg}`);
    }
  }

  const totalTools = rows.reduce((s, r) => s + r.tools, 0);
  const totalBefore = rows.reduce((s, r) => s + r.before, 0);
  const totalAfter = rows.reduce((s, r) => s + r.after, 0);
  const totalSaved = totalBefore > 0 ? Math.round(((totalBefore - totalAfter) / totalBefore) * 100) : 0;

  const lines = [
    "server       tools    before     after   saved",
    ...rows.map(
      (r) =>
        `${r.server.padEnd(12)} ${String(r.tools).padStart(5)} ${r.before
          .toLocaleString("en-US")
          .padStart(9)} ${r.after.toLocaleString("en-US").padStart(9)} ${String(r.savedPct + "%").padStart(7)}`
    ),
    `${"total".padEnd(12)} ${String(totalTools).padStart(5)} ${totalBefore
      .toLocaleString("en-US")
      .padStart(9)} ${totalAfter.toLocaleString("en-US").padStart(9)} ${String(totalSaved + "%").padStart(7)}`,
  ];

  const table = lines.join("\n");
  process.stdout.write(table + "\n");

  const mdLines = [
    "# Narrowband Benchmark Results",
    "",
    "Measured with `cl100k_base` (approx. tokens).",
    "",
    "| server | tools | before | after | saved |",
    "|---|---:|---:|---:|---:|",
    ...rows.map(
      (r) =>
        `| ${r.server} | ${r.tools} | ${r.before.toLocaleString("en-US")} | ${r.after.toLocaleString("en-US")} | ${r.savedPct}% |`
    ),
    `| **total** | **${totalTools}** | **${totalBefore.toLocaleString("en-US")}** | **${totalAfter.toLocaleString("en-US")}** | **${totalSaved}%** |`,
    "",
  ];

  if (skipped.length > 0) {
    mdLines.push("## Skipped servers", "", ...skipped.map((s) => `- ${s}`), "");
  }

  const outPath = resolve(import.meta.dirname, "../results.md");
  writeFileSync(outPath, mdLines.join("\n"), "utf8");
  process.stderr.write(`Wrote ${outPath}\n`);
}

main().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  process.stderr.write(`bench failed: ${msg}\n`);
  process.exit(1);
});
