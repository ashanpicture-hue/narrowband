#!/usr/bin/env node
import { createRequire } from "node:module";
import { copyFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { createInterface } from "node:readline";
import { loadConfig, resolveServerConfig, NarrowbandConfigSchema } from "./config.js";
import { formatReport } from "./log.js";
import { NarrowbandProxy } from "./proxy.js";
import { parseProxyArgs } from "./args.js";
import { slimToolsList } from "./slim.js";
import { countJsonTokens } from "./tokens.js";
import { loadPro } from "./pro.js";

const { version: VERSION } = createRequire(import.meta.url)("../package.json") as { version: string };

function printHelp(): void {
  process.stderr.write(`Usage:
  narrowband [options] -- <command> [args...]     Run as stdio MCP proxy
  narrowband wrap <mcp.json> [--out file]          Rewrite client config to use narrowband
  narrowband report [--since 7d] [--price 3.00] [--json]  Print savings from local log
  narrowband audit <mcp.json>                      Measure upfront token tax per server (free)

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
  -h, --help                   Show this help
`);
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

function runWrap(args: string[]): number {
  const filePath = args.find((a) => !a.startsWith("-"));
  if (!filePath) {
    process.stderr.write("narrowband wrap: missing <mcp.json> path.\n");
    return 1;
  }
  const outIdx = args.indexOf("--out");
  const outPath = outIdx !== -1 ? args[outIdx + 1] : filePath;

  const absIn = resolve(filePath);
  const raw = JSON.parse(readFileSync(absIn, "utf8")) as {
    mcpServers?: Record<string, { command: string; args?: string[]; env?: Record<string, string> }>;
  };

  if (!raw.mcpServers || typeof raw.mcpServers !== "object") {
    process.stderr.write(`narrowband wrap: no "mcpServers" object found in ${absIn}.\n`);
    return 1;
  }

  if (outPath === filePath) copyFileSync(absIn, `${absIn}.bak`);

  for (const [name, srv] of Object.entries(raw.mcpServers)) {
    if (srv.command === "npx" && srv.args?.some((a) => a.startsWith("@narrowband/proxy"))) {
      continue;
    }
    const origArgs = srv.args ?? [];
    srv.args = ["-y", `@narrowband/proxy@${VERSION}`, "--name", name, "--", srv.command, ...origArgs];
    srv.command = "npx";
  }

  writeFileSync(`${absIn}.bak`, readFileSync(absIn), { mode: 0o600 });
  writeFileSync(resolve(outPath), JSON.stringify(raw, null, 2) + "\n", "utf8");
  process.stderr.write(`narrowband: wrote wrapped config to ${resolve(outPath)} (backup at ${absIn}.bak, mode 0600)\n`);
  return 0;
}

async function measureServer(
  name: string,
  command: string,
  args: string[],
  env?: Record<string, string>
): Promise<{ tools: number; before: number; after: number }> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(command, args, {
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, ...env },
      windowsHide: true,
    });

    child.stdin!.on("error", () => { /* EPIPE: child already exited */ });

    const timer = setTimeout(() => {
      child.kill();
      rejectPromise(new Error(`timeout waiting for ${name}`));
    }, 20000);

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
          const cfg = resolveServerConfig(NarrowbandConfigSchema.parse({}), name);
          const before = countJsonTokens(msg.result);
          const slimmed = slimToolsList(msg.result, cfg);
          const after = countJsonTokens(slimmed.result);
          resolvePromise({ tools: slimmed.totalTools, before, after });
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
          clientInfo: { name: "narrowband-audit", version: "0.1.0" },
        },
      }) + "\n"
    );
  });
}

async function runAudit(args: string[]): Promise<number> {
  const filePath = args.find((a) => !a.startsWith("-"));
  if (!filePath) {
    process.stderr.write("narrowband audit: missing <mcp.json> path.\n");
    return 1;
  }

  const absIn = resolve(filePath);
  const raw = JSON.parse(readFileSync(absIn, "utf8")) as {
    mcpServers?: Record<string, { command: string; args?: string[]; env?: Record<string, string> }>;
  };

  if (!raw.mcpServers || typeof raw.mcpServers !== "object") {
    process.stderr.write(`narrowband audit: no "mcpServers" object found in ${absIn}.\n`);
    return 1;
  }

  process.stderr.write("narrowband audit will START these servers (only run on a mcp.json you trust):\n");
  for (const [n, s] of Object.entries(raw.mcpServers)) {
    process.stderr.write(`  ${n}: ${s.command} ${(s.args ?? []).join(" ")}\n`);
  }

  let totalBefore = 0;
  let totalAfter = 0;
  const rows: string[] = [
    "server           tools    before     after   saved",
    "--------------------------------------------------",
  ];

  for (const [name, srv] of Object.entries(raw.mcpServers)) {
    try {
      const m = await measureServer(name, srv.command, srv.args ?? [], srv.env);
      totalBefore += m.before;
      totalAfter += m.after;
      const pct = m.before > 0 ? Math.round(((m.before - m.after) / m.before) * 100) : 0;
      rows.push(
        `${name.padEnd(16)} ${String(m.tools).padStart(5)} ${m.before
          .toLocaleString("en-US")
          .padStart(9)} ${m.after.toLocaleString("en-US").padStart(9)} ${String(pct + "%").padStart(7)}`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      rows.push(`${name.padEnd(16)}   err  (${msg})`);
    }
  }

  const totalPct = totalBefore > 0 ? Math.round(((totalBefore - totalAfter) / totalBefore) * 100) : 0;
  rows.push("--------------------------------------------------");
  rows.push(
    `${"total".padEnd(16)}       ${totalBefore
      .toLocaleString("en-US")
      .padStart(9)} ${totalAfter.toLocaleString("en-US").padStart(9)} ${String(totalPct + "%").padStart(7)}`
  );
  rows.push("");
  rows.push(
    `You are burning ~${totalBefore.toLocaleString("en-US")} approx. tokens/turn on tool definitions.`
  );
  rows.push(
    "Pro unlocks progressive disclosure, result pagination, and auto-generated optimized configs."
  );

  process.stdout.write(rows.join("\n") + "\n");
  return 0;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv.includes("-h") || argv.includes("--help")) {
    printHelp();
    process.exit(argv.length === 0 ? 1 : 0);
  }

  const sub = argv[0];
  if (sub === "wrap") {
    process.exit(runWrap(argv.slice(1)));
  }

  if (sub === "report") {
    const rest = argv.slice(1);
    const sinceIdx = rest.indexOf("--since");
    const priceIdx = rest.indexOf("--price");
    const logIdx = rest.indexOf("--log");
    const asJson = rest.includes("--json");
    const report = formatReport({
      since: sinceIdx !== -1 ? rest[sinceIdx + 1] : undefined,
      pricePerMillion: priceIdx !== -1 ? Number(rest[priceIdx + 1]) : undefined,
      logPath: logIdx !== -1 ? rest[logIdx + 1] : undefined,
      json: asJson,
    });
    process.stdout.write(report + "\n");
    process.exit(0);
  }

  if (sub === "audit") {
    if (argv.includes("--optimize")) {
      const pro = await loadPro();
      if (!pro?.runAudit) {
        process.stderr.write("`audit --optimize` is a Pro feature: https://narrowband.dev\n");
        process.exit(2);
      }
      process.exit(await pro.runAudit(argv.slice(1)));
    }
    process.exit(await runAudit(argv.slice(1)));
  }

  const pro = await loadPro();
  if (pro?.runProxy && argv.includes("--pro")) {
    process.exit(await pro.runProxy(argv.filter((a) => a !== "--pro")));
  }

  let parsed;
  try {
    parsed = parseProxyArgs(argv);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`narrowband: ${msg}\n`);
    process.exit(1);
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
    dryRun,
    childCmd,
    childArgs,
  } = parsed;

  const serverName = name ?? deriveServerName(childCmd, childArgs);
  let rootConfig;
  try {
    rootConfig = loadConfig(configPath);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`narrowband: ${msg}\n`);
    process.exit(1);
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
  });

  for (const sig of ["SIGINT", "SIGTERM"] as const) {
    process.once(sig, () => proxy.kill());
  }

  const exitCode = await proxy.start();
  process.exit(exitCode);
}

main().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  process.stderr.write(`narrowband: fatal error: ${msg}\n`);
  process.exit(1);
});
