#!/usr/bin/env node
import { createRequire } from "node:module";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { loadConfig, resolveServerConfig } from "./config.js";
import { formatReport } from "./log.js";
import { NarrowbandProxy } from "./proxy.js";
import { parseFlags, parseProxyArgs } from "./args.js";
import {
  buildSuggestedConfig,
  formatAuditTable,
  formatHeaviest,
  formatShare,
  measureServer,
  summarizeAudit,
  type AuditRow,
} from "./audit.js";
import { findServerMaps, parseJsonLoose, unwrapServers, wrapServers, type McpServerEntry } from "./wrap.js";

const { version: VERSION } = createRequire(import.meta.url)("../package.json") as { version: string };

// Change this one constant if the site moves to a new domain.
const SITE_URL = "https://narrowband.us.ci";

function printHelp(): void {
  process.stderr.write(`narrowband ${VERSION}

Usage:
  narrowband [options] -- <command> [args...]       Run as stdio MCP proxy
  narrowband wrap <mcp.json> [--out file] [--dry-run]   Route every stdio server in a client config through narrowband
  narrowband unwrap <mcp.json> [--out file] [--dry-run] Undo wrap
  narrowband audit <mcp.json> [options]              Measure the upfront token tax per server
  narrowband report [--since 7d] [--price 3.00] [--turns 50] [--json] [--include-dry-run]
                                                     Print savings from the local log

Proxy options:
  --name <id>                  Server label for logs and config lookups
  --config <path>              Path to narrowband.json
  --max-response-tokens <n>    Token budget for tools/call results (default: 2000)
  --desc-max-chars <n>         Max tool description chars (default: 160)
  --no-slim                    Disable schema slimming
  --no-bound                   Disable response bounding
  --log <path>                 Savings log path
  --profile <name>             Config profile name
  --dry-run                    Measure and log without modifying messages
  --quiet                      Do not print the startup summary line (or set NARROWBAND_QUIET=1)

Audit options:
  --config <path>              narrowband.json to apply while measuring
  --timeout <seconds>          Per-server timeout (default: 30)
  --suggest                    Show the heaviest tools and print a draft narrowband.json
  --share                      Print a shareable one-paragraph summary
  --json                       Machine-readable output

Other:
  -v, --version                Print version
  -h, --help                   Show this help

narrowband never makes network calls of its own and sends no telemetry.
`);
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function readJsonFile(path: string): { value: unknown; hadComments: boolean } {
  let src: string;
  try {
    src = readFileSync(path, "utf8");
  } catch (err) {
    throw new Error(`cannot read ${path}: ${errMsg(err)}`);
  }
  try {
    return parseJsonLoose(src);
  } catch (err) {
    throw new Error(`cannot parse ${path} as JSON: ${errMsg(err)}`);
  }
}

/** Writes <path>.bak only if it does not exist yet, so a second run never destroys the original. */
function backupOnce(path: string): string | null {
  const bak = `${path}.bak`;
  if (existsSync(bak)) return null;
  writeFileSync(bak, readFileSync(path), { mode: 0o600 });
  return bak;
}

function deriveServerName(command: string, args: string[]): string {
  const base = basename(command).replace(/\.(cmd|bat|exe|js|mjs|cjs)$/i, "");
  if ((base === "npx" || base === "node") && args.length > 0) {
    const pkg = args.find((a) => !a.startsWith("-"));
    if (pkg) {
      return pkg.split("/").pop()?.replace(/^server-/, "") || base;
    }
  }
  return base;
}

function runWrap(args: string[], mode: "wrap" | "unwrap"): number {
  let f;
  try {
    f = parseFlags(args, { value: ["--out"], bool: ["--dry-run"] });
  } catch (err) {
    process.stderr.write(`narrowband ${mode}: ${errMsg(err)}\n`);
    return 1;
  }
  const filePath = f.positionals[0];
  if (!filePath) {
    process.stderr.write(`narrowband ${mode}: missing <mcp.json> path.\n`);
    return 1;
  }

  const absIn = resolve(filePath);
  let parsed;
  try {
    parsed = readJsonFile(absIn);
  } catch (err) {
    process.stderr.write(`narrowband ${mode}: ${errMsg(err)}\n`);
    return 1;
  }

  const maps = findServerMaps(parsed.value);
  if (maps.length === 0) {
    process.stderr.write(`narrowband ${mode}: no "mcpServers" or "servers" object found in ${absIn}.\n`);
    return 1;
  }

  const changed: string[] = [];
  for (const map of maps) {
    if (mode === "wrap") {
      const r = wrapServers(map, VERSION);
      changed.push(...r.wrapped);
      for (const n of r.already) process.stderr.write(`narrowband wrap: "${n}" is already wrapped.\n`);
      for (const s of r.skipped) process.stderr.write(`narrowband wrap: skipping "${s.name}" (${s.reason}).\n`);
    } else {
      const r = unwrapServers(map);
      changed.push(...r.unwrapped);
      for (const n of r.untouched) {
        process.stderr.write(`narrowband unwrap: could not restore "${n}" (no "--" separator found).\n`);
      }
    }
  }

  if (changed.length === 0) {
    process.stderr.write(`narrowband ${mode}: nothing to do.\n`);
    return 0;
  }

  const outPath = resolve(f.values["--out"] ?? filePath);
  if (f.flags.has("--dry-run")) {
    process.stderr.write(`narrowband ${mode} --dry-run: would change ${changed.join(", ")}. No files written.\n`);
    return 0;
  }

  if (parsed.hadComments) {
    process.stderr.write(
      `narrowband ${mode}: warning: ${absIn} contains comments or trailing commas; they are not preserved in the rewritten file.\n`
    );
  }

  let bakNote = "";
  if (outPath === absIn) {
    const bak = backupOnce(absIn);
    bakNote = bak ? ` (backup at ${bak}, mode 0600)` : ` (kept existing backup at ${absIn}.bak)`;
  }
  writeFileSync(outPath, JSON.stringify(parsed.value, null, 2) + "\n", "utf8");
  process.stderr.write(
    `narrowband: ${mode === "wrap" ? "wrapped" : "unwrapped"} ${changed.join(", ")}; wrote ${outPath}${bakNote}\n`
  );
  return 0;
}

function runReport(args: string[]): number {
  let f;
  try {
    f = parseFlags(args, {
      value: ["--since", "--price", "--log", "--turns"],
      bool: ["--json", "--include-dry-run"],
    });
  } catch (err) {
    process.stderr.write(`narrowband report: ${errMsg(err)}\n`);
    return 1;
  }
  const price = f.values["--price"] !== undefined ? Number(f.values["--price"]) : undefined;
  const turns = f.values["--turns"] !== undefined ? Number(f.values["--turns"]) : undefined;
  if (price !== undefined && (!Number.isFinite(price) || price < 0)) {
    process.stderr.write(`narrowband report: invalid --price "${f.values["--price"]}".\n`);
    return 1;
  }
  if (turns !== undefined && (!Number.isFinite(turns) || turns <= 0)) {
    process.stderr.write(`narrowband report: invalid --turns "${f.values["--turns"]}".\n`);
    return 1;
  }
  const report = formatReport({
    since: f.values["--since"],
    pricePerMillion: price,
    turnsPerDay: turns,
    logPath: f.values["--log"],
    json: f.flags.has("--json"),
    includeDryRun: f.flags.has("--include-dry-run"),
  });
  process.stdout.write(report + "\n");
  return 0;
}

async function runAudit(args: string[]): Promise<number> {
  let f;
  try {
    f = parseFlags(args, {
      value: ["--config", "--timeout"],
      bool: ["--json", "--share", "--suggest"],
    });
  } catch (err) {
    process.stderr.write(`narrowband audit: ${errMsg(err)}\n`);
    return 1;
  }
  const filePath = f.positionals[0];
  if (!filePath) {
    process.stderr.write("narrowband audit: missing <mcp.json> path.\n");
    return 1;
  }

  const timeoutSec = f.values["--timeout"] !== undefined ? Number(f.values["--timeout"]) : 30;
  if (!Number.isFinite(timeoutSec) || timeoutSec <= 0) {
    process.stderr.write(`narrowband audit: invalid --timeout "${f.values["--timeout"]}".\n`);
    return 1;
  }

  let rootConfig;
  let parsed;
  try {
    rootConfig = loadConfig(f.values["--config"]);
    parsed = readJsonFile(resolve(filePath));
  } catch (err) {
    process.stderr.write(`narrowband audit: ${errMsg(err)}\n`);
    return 1;
  }

  const entries: [string, McpServerEntry][] = [];
  for (const map of findServerMaps(parsed.value)) {
    for (const [name, srv] of Object.entries(map)) {
      if (srv !== null && typeof srv === "object") entries.push([name, srv]);
    }
  }
  if (entries.length === 0) {
    process.stderr.write(`narrowband audit: no "mcpServers" or "servers" object found in ${resolve(filePath)}.\n`);
    return 1;
  }

  const asJson = f.flags.has("--json");
  process.stderr.write("narrowband audit will START these servers (only run on a config you trust):\n");
  for (const [n, s] of entries) {
    process.stderr.write(`  ${n}: ${s.command ?? "(no command)"} ${(s.args ?? []).join(" ")}\n`);
  }

  const rows: AuditRow[] = [];
  for (const [name, srv] of entries) {
    if (typeof srv.command !== "string" || !srv.command) {
      rows.push({ name, status: "skipped", note: "remote/url server, not measurable over stdio" });
      continue;
    }
    process.stderr.write(`  measuring ${name} ...\n`);
    try {
      const m = await measureServer(name, srv.command, Array.isArray(srv.args) ? srv.args : [], {
        env: srv.env,
        timeoutMs: Math.round(timeoutSec * 1000),
        config: resolveServerConfig(rootConfig, name),
        clientVersion: VERSION,
      });
      rows.push({
        name,
        status: "ok",
        tools: m.tools,
        kept: m.kept,
        before: m.before,
        after: m.after,
        heaviest: m.heaviest,
      });
    } catch (err) {
      rows.push({ name, status: "error", note: errMsg(err) });
    }
  }

  const s = summarizeAudit(rows);

  if (asJson) {
    process.stdout.write(
      JSON.stringify(
        { servers: rows, totalBefore: s.totalBefore, totalAfter: s.totalAfter, savedPct: s.totalPct },
        null,
        2
      ) + "\n"
    );
    return s.okCount > 0 ? 0 : 1;
  }

  const out: string[] = [formatAuditTable(rows), ""];
  out.push(
    `You are burning ~${s.totalBefore.toLocaleString("en-US")} approx. tokens/turn on tool definitions; ` +
      `~${s.totalAfter.toLocaleString("en-US")} with narrowband.`
  );

  if (f.flags.has("--suggest")) {
    out.push("", formatHeaviest(rows), "");
    const draft = buildSuggestedConfig(rows);
    if (Object.keys(draft.servers).length === 0) {
      out.push("No single tool is heavy enough to suggest removing; the defaults already fit this setup.");
    } else {
      out.push(
        "Draft narrowband.json. Review before using: denied tools disappear from the model's view.",
        JSON.stringify(draft, null, 2)
      );
    }
  }

  if (f.flags.has("--share") && s.okCount > 0) {
    out.push("", formatShare(s.totalBefore, s.totalAfter, s.okCount, SITE_URL));
  }

  out.push("", `Want this tuned for your stack? ${SITE_URL}/audit?utm_source=cli&utm_medium=audit-footer`);
  process.stdout.write(out.join("\n") + "\n");
  return s.okCount > 0 ? 0 : 1;
}

async function runProxy(argv: string[]): Promise<number> {
  let parsed;
  try {
    parsed = parseProxyArgs(argv);
  } catch (err) {
    process.stderr.write(`narrowband: ${errMsg(err)}\n`);
    return 1;
  }

  const {
    name,
    configPath,
    maxResponseTokens,
    descMaxChars,
    slim,
    bound,
    logPath,
    profile,
    quiet,
    dryRun,
    childCmd,
    childArgs,
  } = parsed;

  const serverName = name ?? deriveServerName(childCmd, childArgs);
  let rootConfig;
  try {
    rootConfig = loadConfig(configPath);
  } catch (err) {
    process.stderr.write(`narrowband: ${errMsg(err)}\n`);
    return 1;
  }
  const resolvedConfig = resolveServerConfig(rootConfig, serverName, {
    maxResponseTokens,
    descMaxChars,
    slim,
    bound,
    profile,
  });

  const proxy = new NarrowbandProxy({
    serverName,
    command: childCmd,
    args: childArgs,
    config: resolvedConfig,
    logPath,
    dryRun,
    quiet: quiet ?? (process.env.NARROWBAND_QUIET === "1" || process.env.NARROWBAND_QUIET === "true"),
    version: VERSION,
  });

  for (const sig of ["SIGINT", "SIGTERM"] as const) {
    process.once(sig, () => proxy.kill());
  }

  return proxy.start();
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  if (argv.length === 0) {
    printHelp();
    return 1;
  }
  // Only treat help/version as ours when they come first, so `-- server --help` reaches the child.
  if (argv[0] === "-h" || argv[0] === "--help" || argv[0] === "help") {
    printHelp();
    return 0;
  }
  if (argv[0] === "-v" || argv[0] === "--version") {
    process.stdout.write(VERSION + "\n");
    return 0;
  }

  switch (argv[0]) {
    case "wrap":
      return runWrap(argv.slice(1), "wrap");
    case "unwrap":
      return runWrap(argv.slice(1), "unwrap");
    case "report":
      return runReport(argv.slice(1));
    case "audit":
      return runAudit(argv.slice(1));
    default:
      return runProxy(argv);
  }
}

/** Sets the exit code and exits once stdout has drained, so piped output is never cut off (notably on Windows). */
function exitAfterFlush(code: number): void {
  process.exitCode = code;
  process.stdout.write("", () => process.exit(code));
}

main()
  .then(exitAfterFlush)
  .catch((err) => {
    process.stderr.write(`narrowband: fatal error: ${errMsg(err)}\n`);
    exitAfterFlush(1);
  });
