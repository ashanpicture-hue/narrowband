import { describe, expect, it } from "vitest";
import { boundToolResult } from "../src/bound.js";
import { resolveServerConfig, NarrowbandConfigSchema } from "../src/config.js";
import { countTokens } from "../src/tokens.js";

describe("boundToolResult", () => {
  const defaultCfg = resolveServerConfig(
    NarrowbandConfigSchema.parse({ defaults: { maxResponseTokens: 120 } }),
    "test"
  );

  it("never truncates when isError is true", () => {
    const longText = "error ".repeat(500);
    const input = {
      isError: true,
      content: [{ type: "text", text: longText }],
    };
    const { result, truncated } = boundToolResult(input, "any_tool", defaultCfg);
    expect(truncated).toBe(false);
    expect(result).toEqual(input);
  });

  it("never touches image or resource items", () => {
    const input = {
      content: [
        { type: "image", data: "base64...", mimeType: "image/png" },
        { type: "text", text: "short" },
      ],
    };
    const { result, truncated } = boundToolResult(input, "any_tool", defaultCfg);
    expect(truncated).toBe(false);
    expect(result).toEqual(input);
  });

  it("truncates large JSON arrays and remains valid JSON with _narrowband note", () => {
    const items = Array.from({ length: 100 }, (_, i) => ({
      id: i + 1,
      title: `Issue number ${i + 1} with some extra text`,
    }));
    const input = {
      content: [{ type: "text", text: JSON.stringify(items) }],
    };
    const { result, truncated } = boundToolResult(input, "list_issues", defaultCfg);
    expect(truncated).toBe(true);
    const outText = (result.content as Array<{ text: string }>)[0].text;
    const parsed = JSON.parse(outText) as Array<Record<string, unknown>>;
    expect(Array.isArray(parsed)).toBe(true);
    const last = parsed[parsed.length - 1];
    expect(typeof last._narrowband).toBe("string");
    expect(countTokens(outText)).toBeLessThanOrEqual(140);
  });

  it("truncates large plain text keeping head and tail", () => {
    const text = Array.from({ length: 200 }, (_, i) => `Line ${i}: some log output here`).join("\n");
    const input = {
      content: [{ type: "text", text }],
    };
    const { result, truncated } = boundToolResult(input, "read_log", defaultCfg);
    expect(truncated).toBe(true);
    const outText = (result.content as Array<{ text: string }>)[0].text;
    expect(outText).toContain("Line 0:");
    expect(outText).toContain("narrowband: cut");
    expect(outText).toContain("Line 199:");
  });

  it("recurses into nested arrays inside JSON objects instead of dropping the key", () => {
    const payload = {
      items: Array.from({ length: 80 }, (_, i) => ({ id: i + 1, name: `Row ${i + 1}` })),
      total: 80,
    };
    const input = {
      content: [{ type: "text", text: JSON.stringify(payload) }],
    };
    const { result, truncated } = boundToolResult(input, "list_rows", defaultCfg);
    expect(truncated).toBe(true);
    const outText = (result.content as Array<{ text: string }>)[0].text;
    const parsed = JSON.parse(outText) as { items: Array<Record<string, unknown>> };
    expect(Array.isArray(parsed.items)).toBe(true);
    expect(parsed.items.length).toBeLessThan(80);
    expect(typeof parsed.items[parsed.items.length - 1]._narrowband).toBe("string");
  });

  it("bounds structuredContent when present", () => {
    const items = Array.from({ length: 80 }, (_, i) => ({ id: i + 1, label: `Item ${i + 1}` }));
    const input = {
      content: [{ type: "text", text: "ok" }],
      structuredContent: { items },
    };
    const { result, truncated } = boundToolResult(input, "list_items", defaultCfg);
    expect(truncated).toBe(true);
    const sc = result.structuredContent as { items: Array<Record<string, unknown>> };
    expect(sc.items.length).toBeLessThan(80);
    expect(typeof sc.items[sc.items.length - 1]._narrowband).toBe("string");
  });
});
