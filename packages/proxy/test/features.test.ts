import { spawn } from "node:child_process";
import { createServer, type Server } from "node:http";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { countJsonTokens, modelView } from "../src/tokens.js";
import { wrapServers, unwrapServers, type ServerMap } from "../src/wrap.js";

const cli = resolve(import.meta.dirname, "../dist/cli.js");
const dir = mkdtempSync(join(tmpdir(), "nb-features-"));
const log = join(dir, "savings.jsonl");

const TOOLS = Array.from({ length: 12 }, (_, i) => ({
  name: `tool_${i}`,
  description: `Does job number ${i} with a long explanation of everything it can do. More prose here.`,
  inputSchema: { type: "object", properties: { q: { type: "string", description: "Search text" } } },
}));

/** A tiny Streamable HTTP server: JSON for initialize, SSE for the rest, two pages of tools. */
function answer(msg: { id?: unknown; method?: string; params?: any }): unknown {
  if (msg.method === "initialize") return { protocolVersion: "2025-06-18", capabilities: {} };
  if (msg.method === "tools/list") {
    return msg.params?.cursor ? { tools: TOOLS.slice(6) } : { tools: TOOLS.slice(0, 6), nextCursor: "2" };
  }
  if (msg.method === "tools/call") {
    return { content: [{ type: "text", text: `${msg.params.name}:${JSON.stringify(msg.params.arguments)}` }] };
  }
  return {};
}

let http: Server;
let url: string;
const seen: { auth?: string; session?: string; method?: string }[] = [];

beforeAll(async () => {
  http = createServer((req, res) => {
    if (req.method !== "POST") return void res.writeHead(req.method === "DELETE" ? 200 : 405).end();
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const msg = JSON.parse(body);
      seen.push({
        auth: req.headers.authorization,
        session: req.headers["mcp-session-id"] as string | undefined,
        method: msg.method,
      });
      if (req.headers.authorization !== "Bearer test-token" && (req.headers.authorization !== "Bearer t0ken")) return void res.writeHead(401).end();
      if (msg.id === undefined) return void res.writeHead(202).end();
      const reply = JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: answer(msg) });
      if (msg.method === "initialize") {
        res.writeHead(200, { "content-type": "application/json", "mcp-session-id": "s1" }).end(reply);
      } else {
        res.writeHead(200, { "content-type": "text/event-stream" }).end(`event: message\ndata: ${reply}\n\n`);
      }
    });
  });
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${(http.address() as { port: number }).port}/mcp`;
});

afterAll(() => {
  http.close();
  rmSync(dir, { recursive: true, force: true });
});

function runCli(args: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn("node", [cli, ...args], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", rejectPromise);
    child.on("close", (code) => resolvePromise({ code, stdout, stderr }));
  });
}

/** Sends messages one at a time, waiting for each request's response. */
async function session(args: string[], messages: Record<string, unknown>[]): Promise<any[]> {
  const child = spawn("node", [cli, ...args], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  const got: any[] = [];
  let wake = (): void => {};
  createInterface({ input: child.stdout! }).on("line", (line) => {
    got.push(JSON.parse(line));
    wake();
  });
  for (const m of messages) {
    child.stdin!.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
    while (m.id !== undefined && !got.some((r) => r.id === m.id)) await new Promise<void>((r) => (wake = r));
  }
  child.stdin!.end();
  await new Promise((r) => child.on("exit", r));
  return got;
}

const handshake = [
  { id: 1, method: "initialize", params: {} },
  { method: "notifications/initialized" },
];

describe("token counts", () => {
  it("counts only what the model reads", () => {
    const tool = { name: "a", description: "Reads a file.", inputSchema: { type: "object" } };
    const extras = { title: "A", icons: [{ src: "data:image/png;base64," + "iVBOR".repeat(500) }], outputSchema: { type: "object" } };
    expect(countJsonTokens(modelView([{ ...tool, ...extras }]))).toBe(countJsonTokens({ tools: [tool] }));
  });
});

describe("remote servers", () => {
  it("proxies Streamable HTTP with headers, sessions and SSE", async () => {
    const got = await session(
      ["--url", url, "--header", "Authorization: Bearer t0ken", "--quiet", "--log", log],
      [...handshake, { id: 2, method: "tools/list", params: {} }]
    );
    expect(got.find((r) => r.id === 2).result.tools).toHaveLength(6);
    expect(seen.find((s) => s.method === "tools/list")).toMatchObject({ session: "s1", auth: "Bearer t0ken" });
  });

  it("turns an HTTP failure into a JSON-RPC error", async () => {
    const got = await session(["--url", url, "--quiet", "--log", log], [handshake[0]]);
    expect(got[0].error.message).toContain("HTTP 401");
  });

  it("audits a remote server and writes an escaped report", async () => {
    const config = join(dir, "mcp.json");
    const report = join(dir, "report.html");
    writeFileSync(config, JSON.stringify({ mcpServers: { remote: { url, headers: { Authorization: "Bearer t0ken" } } } }));
    const child = spawn("node", [cli, "audit", config, "--report", report, "--prepared-for", "<Acme>"]);
    let out = "";
    child.stdout.on("data", (c) => (out += c));
    await new Promise((r) => child.on("exit", r));
    expect(out).toContain("remote");
    const html = readFileSync(report, "utf8");
    expect(html).toContain("&lt;Acme&gt;");
    expect(html).not.toContain("<Acme>");
    expect(html).not.toContain("t0ken");
  });
});

describe("audit token budget", () => {
  const config = join(dir, "budget-mcp.json");

  beforeAll(() => {
    writeFileSync(config, JSON.stringify({
      mcpServers: {
        remote: { url, headers: { Authorization: "Bearer test-token" } },
      },
    }));
  });

  it("fails above the budget and prints the total plus heaviest tools", async () => {
    const result = await runCli(["audit", config, "--max-tokens", "0"]);
    expect(result.code).toBe(1);
    expect(result.stdout).toContain("Token budget exceeded");
    expect(result.stdout).toContain("tool_");
    expect(result.stdout).toContain("total");
  });

  it("succeeds when the measured total is within the budget", async () => {
    const result = await runCli(["audit", config, "--max-tokens=1000000"]);
    expect(result.code).toBe(0);
    expect(result.stdout).not.toContain("Token budget exceeded");
  });

  it("includes the exceeded budget and per-server tool details in JSON output", async () => {
    const result = await runCli(["audit", config, "--max-tokens", "0", "--json"]);
    expect(result.code).toBe(1);
    const summary = JSON.parse(result.stdout);
    expect(summary.maxTokens).toBe(0);
    expect(summary.overBudget).toBe(true);
    expect(summary.totalBefore).toBeGreaterThan(0);
    expect(summary.servers[0].heaviest.length).toBeGreaterThan(0);
  });

  it("rejects invalid budgets before starting any server", async () => {
    const requestsBefore = seen.length;
    for (const value of ["not-a-number", "-1", "1.5", "9007199254740992"]) {
      const result = await runCli(["audit", config, "--max-tokens", value]);
      expect(result.code).toBe(1);
      expect(result.stderr).toContain("invalid --max-tokens");
    }
    expect(seen).toHaveLength(requestsBefore);
  });
});

describe("on-demand loading", () => {
  it("lists two tools, finds definitions, calls through, and enforces deny", async () => {
    const config = join(dir, "narrowband.json");
    writeFileSync(config, JSON.stringify({ servers: { lazy: { deny: ["tool_11"] } } }));
    const call = (id: number, name: string, args: unknown) => ({
      id,
      method: "tools/call",
      params: { name, arguments: args },
    });
    const got = await session(
      ["--url", url, "--header", "Authorization: Bearer t0ken", "--lazy", "--name", "lazy", "--config", config, "--quiet", "--log", log],
      [
        ...handshake,
        { id: 2, method: "tools/list", params: {} },
        call(3, "find_tools", { query: "tool_7" }),
        call(4, "call_tool", { name: "tool_7", arguments: { q: "x" } }),
        call(5, "call_tool", { name: "tool_11" }),
      ]
    );
    const byId = (id: number) => got.find((r) => r.id === id);
    expect(byId(2).result.tools.map((t: any) => t.name)).toEqual(["find_tools", "call_tool"]);
    expect(byId(2).result.tools[0].description).toContain("tool_10");
    expect(byId(2).result.tools[0].description).not.toContain("tool_11");
    expect(JSON.parse(byId(3).result.content[0].text)[0].name).toBe("tool_7");
    expect(byId(4).result.content[0].text).toBe('tool_7:{"q":"x"}');
    expect(byId(5).error.message).toContain("disabled");
    expect(got.some((r) => String(r.id).startsWith("narrowband-"))).toBe(false);
  });
});

describe("wrap --remote", () => {
  it("round-trips a url server without putting secrets in args", () => {
    const original = { type: "http", url: "https://example.com/mcp", headers: { Authorization: "Bearer s3cret" } };
    const map: ServerMap = { r: structuredClone(original) };
    expect(wrapServers(map, "1.0.0").skipped).toHaveLength(1);
    wrapServers(map, "1.0.0", { remote: true });
    expect(map.r.args!.join(" ")).not.toContain("s3cret");
    expect(map.r.command).toBe("npx");
    unwrapServers(map);
    expect(map.r).toEqual(original);
  });
});
