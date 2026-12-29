import { describe, expect, it } from "vitest";
import { summarizeAudit, type AuditRow } from "../src/audit.js";

describe("summarizeAudit token budget", () => {
  const rows: AuditRow[] = [
    { name: "one", status: "ok", before: 120, after: 60 },
    { name: "two", status: "ok", before: 80, after: 40 },
    { name: "broken", status: "error", before: 900, after: 0 },
    { name: "skipped", status: "skipped", before: 500, after: 0 },
  ];

  it("marks a total above the configured budget", () => {
    expect(summarizeAudit(rows, 199)).toMatchObject({
      totalBefore: 200,
      totalAfter: 100,
      okCount: 2,
      maxTokens: 199,
      overBudget: true,
    });
  });

  it("passes when the total is equal to or below the budget", () => {
    expect(summarizeAudit(rows, 200).overBudget).toBe(false);
    expect(summarizeAudit(rows, 201).overBudget).toBe(false);
  });

  it("keeps the existing summary behavior when no budget is supplied", () => {
    expect(summarizeAudit(rows)).toMatchObject({
      totalBefore: 200,
      totalAfter: 100,
      totalPct: 50,
      okCount: 2,
      overBudget: false,
    });
  });
});
