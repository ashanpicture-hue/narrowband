import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { slimToolsList, isToolAllowed } from "../src/slim.js";
import { resolveServerConfig, NarrowbandConfigSchema } from "../src/config.js";
import { countJsonTokens } from "../src/tokens.js";

const githubFixturePath = resolve(import.meta.dirname, "fixtures/github.tools.json");

describe("slimToolsList", () => {
  it.skipIf(!existsSync(githubFixturePath))(
    "slims real GitHub MCP tools/list fixture while preserving required keys and properties",
    () => {
      const raw = JSON.parse(readFileSync(githubFixturePath, "utf8")) as {
        tools: Array<{
          name: string;
          description?: string;
          inputSchema?: {
            type?: string;
            properties?: Record<string, unknown>;
            required?: string[];
          };
        }>;
      };

      const cfg = resolveServerConfig(NarrowbandConfigSchema.parse({}), "github");
      const beforeTokens = countJsonTokens(raw);
      const { result, totalTools, keptTools } = slimToolsList(raw, cfg);
      const afterTokens = countJsonTokens(result);

      expect(totalTools).toBe(raw.tools.length);
      expect(keptTools).toBe(raw.tools.length);
      expect(afterTokens).toBeLessThan(beforeTokens);

      const slimmedTools = result.tools as typeof raw.tools;
      for (let i = 0; i < raw.tools.length; i++) {
        const orig = raw.tools[i];
        const slim = slimmedTools[i];
        expect(slim.name).toBe(orig.name);
        if (orig.inputSchema?.type) {
          expect(slim.inputSchema?.type).toBe(orig.inputSchema.type);
        }
        if (orig.inputSchema?.required) {
          expect(slim.inputSchema?.required).toEqual(orig.inputSchema.required);
        }
        if (orig.inputSchema?.properties) {
          expect(Object.keys(slim.inputSchema?.properties ?? {})).toEqual(
            Object.keys(orig.inputSchema.properties)
          );
        }
      }
    }
  );

  it("filters tools using allow and deny glob patterns", () => {
    const cfg = resolveServerConfig(
      NarrowbandConfigSchema.parse({
        servers: {
          github: {
            allow: ["get_*", "list_*"],
            deny: ["*_gist*"],
          },
        },
      }),
      "github"
    );

    expect(isToolAllowed("get_issue", cfg)).toBe(true);
    expect(isToolAllowed("list_issues", cfg)).toBe(true);
    expect(isToolAllowed("get_gist", cfg)).toBe(false);
    expect(isToolAllowed("create_issue", cfg)).toBe(false);
  });

  it("preserves snake_case tool names inside descriptions", () => {
    const cfg = resolveServerConfig(NarrowbandConfigSchema.parse({}), "github");
    const input = {
      tools: [
        {
          name: "create_issue",
          description: "Use **create_issue** after checking `list_issues` and get_file_contents.",
          inputSchema: { type: "object", properties: {} },
        },
      ],
    };
    const { result } = slimToolsList(input, cfg);
    const desc = (result.tools as Array<{ description: string }>)[0].description;
    expect(desc).toContain("create_issue");
    expect(desc).toContain("list_issues");
    expect(desc).toContain("get_file_contents");
  });
});
