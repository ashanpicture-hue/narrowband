import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { describe, expect, it } from "vitest";

const cliPath = resolve(import.meta.dirname, "../dist/cli.js");

function runProxySession(
  extraArgs: string[],
  requests: Array<Record<string, unknown>>
): Promise<Array<Record<string, unknown>>> {
  return new Promise((resolvePromise, rejectPromise) => {
    const fakeServerCode = `
      const readline = require("readline");
      const rl = readline.createInterface({ input: process.stdin });
      rl.on("line", (line) => {
        if (!line.trim()) return;
        const msg = JSON.parse(line);
        if (msg.method === "tools/list") {
          process.stdout.write(JSON.stringify({
            jsonrpc: "2.0",
            id: msg.id,
            result: {
              tools: [
                {
                  name: "allowed_tool",
                  description: "This tool allows you to do something. Extra noise sentence.",
                  inputSchema: {
                    $schema: "http://json-schema.org/draft-07/schema#",
                    type: "object",
                    properties: { q: { type: "string", description: "The q" } },
                    required: ["q"]
                  }
                },
                {
                  name: "secret_tool",
                  description: "Should be denied.",
                  inputSchema: { type: "object", properties: {} }
                }
              ]
            }
          }) + "\\n");
        } else if (msg.method === "tools/call") {
          const big = Array.from({ length: 100 }, (_, i) => ({ id: i, text: "row " + i }));
          process.stdout.write(JSON.stringify({
            jsonrpc: "2.0",
            id: msg.id,
            result: { content: [{ type: "text", text: JSON.stringify(big) }] }
          }) + "\\n");
        }
      });
    `;

    const child = spawn(
      "node",
      [cliPath, ...extraArgs, "--", "node", "-e", fakeServerCode],
      { stdio: ["pipe", "pipe", "pipe"], windowsHide: true }
    );

    const responses: Array<Record<string, unknown>> = [];
    const rl = createInterface({ input: child.stdout!, crlfDelay: Infinity });
    rl.on("line", (line) => {
      if (!line.trim()) return;
      responses.push(JSON.parse(line) as Record<string, unknown>);
      if (responses.length === requests.length) {
        child.stdin!.end();
      }
    });

    child.on("error", rejectPromise);
    child.on("exit", () => resolvePromise(responses));

    for (const req of requests) {
      child.stdin!.write(JSON.stringify(req) + "\n");
    }
  });
}

describe("e2e proxy", () => {
  it("rejects an unknown profile before launching the upstream server", () => {
    const dir = mkdtempSync(join(tmpdir(), "nb-profile-"));
    const cfgPath = join(dir, "config.json");
    const marker = join(dir, "started");
    writeFileSync(cfgPath, JSON.stringify({ profiles: { readonly: { e2e: { deny: ["write_file"] } } } }));

    try {
      const result = spawnSync(process.execPath, [
        cliPath, "--name", "e2e", "--config", cfgPath, "--profile", "readonyl", "--quiet", "--",
        process.execPath, "-e", `require("node:fs").writeFileSync(process.argv[1], "started")`, marker,
      ], { input: "", encoding: "utf8", windowsHide: true, timeout: 10000 });
      expect(result.error).toBeUndefined();
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('unknown --profile "readonyl"');
      expect(result.stderr).toContain('"readonly"');
      expect(result.stdout).toBe("");
      expect(existsSync(marker)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("slims tools/list, bounds tools/call, and blocks denied tools", async () => {
    const cfgPath = join(tmpdir(), `nb-e2e-${Date.now()}.json`);
    writeFileSync(
      cfgPath,
      JSON.stringify({
        defaults: { maxResponseTokens: 100, descMaxChars: 80 },
        servers: { e2e: { deny: ["secret_*"] } },
      }),
      "utf8"
    );

    try {
      const responses = await runProxySession(
        ["--name", "e2e", "--config", cfgPath],
        [
          { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
          { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "secret_tool", arguments: {} } },
          { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "allowed_tool", arguments: { q: "x" } } },
        ]
      );

      const listResp = responses.find((r) => r.id === 1) as { result: { tools: Array<{ name: string }> } };
      expect(listResp.result.tools.map((t) => t.name)).toEqual(["allowed_tool"]);

      const deniedResp = responses.find((r) => r.id === 2) as { error: { message: string } };
      expect(deniedResp.error.message).toContain('Tool "secret_tool" is disabled');

      const callResp = responses.find((r) => r.id === 3) as { result: { content: Array<{ text: string }> } };
      const parsed = JSON.parse(callResp.result.content[0].text) as Array<Record<string, unknown>>;
      expect(typeof parsed[parsed.length - 1]._narrowband).toBe("string");
    } finally {
      unlinkSync(cfgPath);
    }
  });
});
