import { describe, expect, it } from "vitest";
import { parseProxyArgs } from "../src/args.js";

describe("parseProxyArgs", () => {
  it("parses arguments when -- separator is present", () => {
    const res = parseProxyArgs([
      "--name",
      "fs",
      "--no-slim",
      "--",
      "npx",
      "-y",
      "@modelcontextprotocol/server-filesystem",
      "E:\\narrowband",
    ]);

    expect(res).toEqual({
      name: "fs",
      slim: false,
      dryRun: false,
      childCmd: "npx",
      childArgs: ["-y", "@modelcontextprotocol/server-filesystem", "E:\\narrowband"],
    });
  });

  it("parses arguments when -- separator is stripped (e.g. MCP Inspector)", () => {
    const res = parseProxyArgs([
      "--name",
      "fs",
      "npx",
      "-y",
      "@modelcontextprotocol/server-filesystem",
      "E:\\narrowband",
    ]);

    expect(res).toEqual({
      name: "fs",
      dryRun: false,
      childCmd: "npx",
      childArgs: ["-y", "@modelcontextprotocol/server-filesystem", "E:\\narrowband"],
    });
  });

  it("throws with received args when child command is missing", () => {
    expect(() => parseProxyArgs(["--name", "fs"])).toThrow(
      /missing child command \(received args: \["--name","fs"\]\)/
    );
  });
});
