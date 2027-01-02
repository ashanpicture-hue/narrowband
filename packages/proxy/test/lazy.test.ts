import { describe, expect, it } from "vitest";
import { findTools, type Tool } from "../src/lazy.js";

describe("findTools", () => {
  it("matches parameter names in inputSchema.properties", () => {
    const catalog: Tool[] = [
      {
        name: "update_pull_request",
        description: "Modify metadata on a pull request",
        inputSchema: {
          type: "object",
          properties: {
            pull_number: { type: "number" },
            reviewer: { type: "string" },
          },
        },
      },
      {
        name: "list_issues",
        description: "List repository issues",
        inputSchema: {
          type: "object",
          properties: { state: { type: "string" } },
        },
      },
    ];

    expect(findTools(catalog, "reviewer").map((t) => t.name)).toEqual(["update_pull_request"]);
  });

  it("ranks exact and tool-name matches higher than parameter-name matches", () => {
    const catalog: Tool[] = [
      {
        name: "update_pull_request",
        description: "Modify pull request",
        inputSchema: {
          type: "object",
          properties: { reviewer: { type: "string" } },
        },
      },
      {
        name: "add_reviewer_note",
        description: "Attach a note",
        inputSchema: {
          type: "object",
          properties: { body: { type: "string" } },
        },
      },
      {
        name: "reviewer",
        description: "Inspect status",
        inputSchema: {
          type: "object",
          properties: { id: { type: "string" } },
        },
      },
      {
        name: "request_changes",
        description: "Ask a reviewer for feedback",
        inputSchema: {
          type: "object",
          properties: { comment: { type: "string" } },
        },
      },
    ];

    expect(findTools(catalog, "reviewer").map((t) => t.name)).toEqual([
      "reviewer",
      "add_reviewer_note",
      "request_changes",
      "update_pull_request",
    ]);
  });

  it("keeps the 8-match limit when many tools match by parameter name", () => {
    const catalog: Tool[] = Array.from({ length: 12 }, (_, i) => ({
      name: `tool_${i}`,
      description: "Generic action",
      inputSchema: {
        type: "object",
        properties: { reviewer: { type: "string" } },
      },
    }));

    expect(findTools(catalog, "reviewer")).toHaveLength(8);
  });

  it("ignores missing or non-object inputSchema and properties safely", () => {
    const catalog: Tool[] = [
      { name: "no_schema", description: "Plain tool" },
      { name: "null_schema", description: "Plain tool", inputSchema: null },
      { name: "array_props", description: "Plain tool", inputSchema: { properties: ["reviewer"] } },
      {
        name: "valid_tool",
        description: "Plain tool",
        inputSchema: { type: "object", properties: { reviewer: { type: "string" } } },
      },
    ];

    expect(findTools(catalog, "reviewer").map((t) => t.name)).toEqual(["valid_tool"]);
  });
});
