import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
import {
  NarrowbandConfigSchema,
  countJsonTokens,
  measureServer,
  metaTools,
  modelView,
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
  source: string;
  tools: number;
  before: number;
  after: number;
  savedPct: number;
  lazy: number;
}

const root = resolve(import.meta.dirname, "..");
const binDir = join(root, "node_modules", ".bin");

// Servers are installed as devDependencies (not fetched with `npx -y`), so the run
// never spends its timeout on downloads. Their .bin shims are put on PATH.
const TARGETS: ServerTarget[] = [
  { name: "filesystem", command: "mcp-server-filesystem", args: [resolve(root, "..")] },
  { name: "memory", command: "mcp-server-memory", args: [] },
  { name: "sequential-thinking", command: "mcp-server-sequential-thinking", args: [] },
  { name: "everything", command: "mcp-server-everything", args: ["stdio"] },
];

const FIXTURE = resolve(root, "../packages/proxy/test/fixtures/github.tools.json");
const TIMEOUT_MS = 60_000;

function withBinOnPath(): void {
  const key = Object.keys(process.env).find((k) => k.toLowerCase() === "path") ?? "PATH";
  process.env[key] = `${binDir}${delimiter}${process.env[key] ?? ""}`;
}

const fmt = (n: number): string => n.toLocaleString("en-US");

async function main(): Promise<void> {
  withBinOnPath();
  const rootConfig = NarrowbandConfigSchema.parse({});
  const rows: BenchRow[] = [];
  const skipped: string[] = [];

  for (const target of TARGETS) {
    try {
      const cfg = resolveServerConfig(rootConfig, target.name);
      const m = await measureServer(target.name, target.command, target.args, {
        timeoutMs: TIMEOUT_MS,
        config: cfg,
        clientVersion: "bench",
      });
      rows.push({
        server: target.name,
        source: "live server",
        tools: m.tools,
        before: m.before,
        after: m.after,
        savedPct: m.before > 0 ? Math.round(((m.before - m.after) / m.before) * 100) : 0,
        lazy: m.lazy,
      });
    } catch (err) {
      skipped.push(`${target.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (existsSync(FIXTURE)) {
    const raw = JSON.parse(readFileSync(FIXTURE, "utf8")) as Record<string, unknown>;
    const cfg = resolveServerConfig(rootConfig, "github");
    const before = countJsonTokens(modelView(raw.tools));
    const slimmed = slimToolsList(raw, cfg);
    const after = countJsonTokens(modelView(slimmed.result.tools));
    rows.push({
      server: "github (fixture)",
      source: "captured tools/list",
      tools: slimmed.totalTools,
      before,
      after,
      savedPct: before > 0 ? Math.round(((before - after) / before) * 100) : 0,
      lazy: countJsonTokens(modelView(metaTools(slimmed.result.tools as Record<string, unknown>[]))),
    });
  }

  const totalTools = rows.reduce((s, r) => s + r.tools, 0);
  const totalBefore = rows.reduce((s, r) => s + r.before, 0);
  const totalAfter = rows.reduce((s, r) => s + r.after, 0);
  const totalSaved = totalBefore > 0 ? Math.round(((totalBefore - totalAfter) / totalBefore) * 100) : 0;

  const w = Math.max(12, ...rows.map((r) => r.server.length + 1));
  const lines = [
    `${"server".padEnd(w)}tools    before     after   saved`,
    ...rows.map(
      (r) =>
        `${r.server.padEnd(w)}${String(r.tools).padStart(5)} ${fmt(r.before).padStart(9)} ${fmt(r.after).padStart(9)} ${String(
          r.savedPct + "%"
        ).padStart(7)}`
    ),
    `${"total".padEnd(w)}${String(totalTools).padStart(5)} ${fmt(totalBefore).padStart(9)} ${fmt(totalAfter).padStart(9)} ${String(
      totalSaved + "%"
    ).padStart(7)}`,
  ];
  process.stdout.write(lines.join("\n") + "\n");

  const totalLazy = rows.reduce((s, r) => s + r.lazy, 0);
  const lazyPct = (lazy: number, before: number) => (before > 0 ? Math.round(((before - lazy) / before) * 100) : 0);

  const md = [
    "# Narrowband Benchmark Results",
    "",
    "Measured with `cl100k_base` (approx. tokens) on the default configuration.",
    "Counts cover what the model reads: each tool's name, description and input schema. Icons are not counted.",
    "",
    "`--lazy` is on-demand loading: only `find_tools` and `call_tool` are listed up front.",
    "Definitions looked up during a session use extra tokens on top of that figure.",
    "",
    "| server | source | tools | before | slimmed | saved | --lazy | saved |",
    "|---|---|---:|---:|---:|---:|---:|---:|",
    ...rows.map(
      (r) => `| ${r.server} | ${r.source} | ${r.tools} | ${fmt(r.before)} | ${fmt(r.after)} | ${r.savedPct}% | ${fmt(r.lazy)} | ${lazyPct(r.lazy, r.before)}% |`
    ),
    `| **total** | | **${totalTools}** | **${fmt(totalBefore)}** | **${fmt(totalAfter)}** | **${totalSaved}%** | **${fmt(totalLazy)}** | **${lazyPct(totalLazy, totalBefore)}%** |`,
    "",
  ];
  if (skipped.length > 0) {
    md.push("## Skipped servers", "", ...skipped.map((s) => `- ${s}`), "");
  }
  const outPath = resolve(root, "results.md");
  writeFileSync(outPath, md.join("\n"), "utf8");
  process.stderr.write(`Wrote ${outPath}\n`);
}

main().catch((err) => {
  process.stderr.write(`bench failed: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
