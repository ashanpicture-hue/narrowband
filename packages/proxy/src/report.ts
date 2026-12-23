import { summarizeAudit, type AuditRow } from "./audit.js";

export interface ReportOptions {
  /** USD per million input tokens. */
  price: number;
  /** Model turns per day across the whole team. */
  turns: number;
  preparedFor?: string;
  preparedBy?: string;
  date: string;
  format: "html" | "md";
}

const WORK_DAYS = 30;
const fmt = (n: number): string => Math.round(n).toLocaleString("en-US");
const usd = (n: number): string => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (before: number, after: number): number => (before > 0 ? Math.round(((before - after) / before) * 100) : 0);

/** Server and tool names come from third-party servers, so nothing is trusted as markup. */
const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const escapeMd = (s: string): string => s.replace(/[|\\`*_<>[\]]/g, "\\$&").replace(/\s+/g, " ");

interface Model {
  title: string;
  summary: string[];
  tables: { heading: string; head: string[]; rows: string[][] }[];
  recommendations: string[];
  notes: string[];
}

function buildModel(rows: AuditRow[], o: ReportOptions): Model {
  const ok = rows.filter((r) => r.status === "ok");
  const s = summarizeAudit(rows);
  const lazy = ok.reduce((n, r) => n + (r.lazy ?? r.after ?? 0), 0);
  const monthly = (tokens: number): number => ((tokens * o.turns * WORK_DAYS) / 1_000_000) * o.price;

  const scenarios = [
    ["Today", fmt(s.totalBefore), "-", usd(monthly(s.totalBefore))],
    ["Slimmed definitions", fmt(s.totalAfter), `${pct(s.totalBefore, s.totalAfter)}%`, usd(monthly(s.totalAfter))],
    ["On-demand loading", fmt(lazy), `${pct(s.totalBefore, lazy)}%`, usd(monthly(lazy))],
  ];

  const heavy = ok
    .flatMap((r) => (r.heaviest ?? []).map((t) => ({ server: r.name, ...t })))
    .sort((a, b) => b.before - a.before)
    .slice(0, 10);

  const recommendations: string[] = [];
  for (const r of [...ok].sort((a, b) => (b.before ?? 0) - (a.before ?? 0))) {
    const before = r.before ?? 0;
    const after = r.after ?? 0;
    const onDemand = r.lazy ?? after;
    if ((r.tools ?? 0) >= 10 && pct(after, onDemand) >= 50) {
      recommendations.push(
        `${r.name}: turn on on-demand loading ("lazy": true). ${fmt(before)} → ${fmt(onDemand)} tokens per turn. Individual tool approval rules stop applying, so review destructive tools first.`
      );
    } else if (pct(before, after) >= 20) {
      recommendations.push(`${r.name}: wrap with the default settings. ${fmt(before)} → ${fmt(after)} tokens per turn.`);
    } else {
      recommendations.push(
        `${r.name}: descriptions are already lean (${pct(before, after)}% from slimming). Remove the tools you never use with a "deny" list.`
      );
    }
  }
  if (heavy.some((t) => t.before >= 500)) {
    recommendations.push("Review the heaviest tools below and deny any your team has not called recently.");
  }
  for (const r of rows.filter((x) => x.status !== "ok")) {
    recommendations.push(`${r.name}: not measured (${r.note ?? r.status}). Not included in the totals.`);
  }

  return {
    title: o.preparedFor ? `MCP token audit for ${o.preparedFor}` : "MCP token audit",
    summary: [
      `${ok.length} server${ok.length === 1 ? "" : "s"} measured, ${ok.reduce((n, r) => n + (r.tools ?? 0), 0)} tools.`,
      `${fmt(s.totalBefore)} approx. tokens of tool definitions are loaded before anyone types a prompt.`,
      `Cost assumption: ${fmt(o.turns)} turns a day, ${WORK_DAYS} days, ${usd(o.price)} per million input tokens.`,
    ],
    tables: [
      { heading: "What it costs each month", head: ["Setup", "Tokens per turn", "Saved", "Cost per month"], rows: scenarios },
      {
        heading: "Per server",
        head: ["Server", "Tools", "Today", "Slimmed", "On demand"],
        rows: ok.map((r) => [r.name, String(r.tools ?? 0), fmt(r.before ?? 0), fmt(r.after ?? 0), fmt(r.lazy ?? 0)]),
      },
      {
        heading: "Heaviest tools",
        head: ["Server", "Tool", "Today", "Slimmed"],
        rows: heavy.map((t) => [t.server, t.name, fmt(t.before), fmt(t.after)]),
      },
    ],
    recommendations,
    notes: [
      "Token counts use cl100k_base, an approximation for Claude and Gemini.",
      "Costs assume every turn pays the full input price. With prompt caching the real cost is lower, often much lower.",
      "Some clients already load tool definitions on demand; for those, the saving is smaller than shown.",
      "On-demand loading adds a lookup call, and the definitions it returns use tokens too.",
    ],
  };
}

export function renderReport(rows: AuditRow[], o: ReportOptions): string {
  const m = buildModel(rows, o);
  const byline = [o.preparedBy ? `Prepared by ${o.preparedBy}` : "Generated with Narrowband", o.date].join(" · ");

  if (o.format === "md") {
    const out = [`# ${escapeMd(m.title)}`, "", escapeMd(byline), "", ...m.summary.map((l) => `- ${l}`), ""];
    for (const t of m.tables) {
      if (t.rows.length === 0) continue;
      out.push(`## ${t.heading}`, "", `| ${t.head.join(" | ")} |`, `|${t.head.map(() => "---").join("|")}|`);
      out.push(...t.rows.map((r) => `| ${r.map(escapeMd).join(" | ")} |`), "");
    }
    out.push("## What to do", "", ...m.recommendations.map((r) => `- ${escapeMd(r)}`), "");
    out.push("## How to read these numbers", "", ...m.notes.map((n) => `- ${n}`), "");
    return out.join("\n");
  }

  const table = (t: Model["tables"][number]): string =>
    t.rows.length === 0
      ? ""
      : `<h2>${t.heading}</h2><div class="scroll"><table><tr>${t.head.map((h) => `<th>${h}</th>`).join("")}</tr>${t.rows
          .map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join("")}</tr>`)
          .join("")}</table></div>`;
  const list = (items: string[]): string => `<ul>${items.map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</ul>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(m.title)}</title>
<style>
body{font:16px/1.55 system-ui,sans-serif;color:#0b0f1a;background:#fff;max-width:820px;margin:0 auto;padding:32px 20px}
h1{font-size:1.9rem;margin:0 0 4px}h2{font-size:1.15rem;margin:36px 0 10px}
.by{color:#555a66;margin:0 0 24px}
.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:.92rem}
th,td{text-align:left;padding:9px 10px;border-bottom:1px solid #e2e0dc}
th:nth-child(n+3),td:nth-child(n+3){text-align:right;font-variant-numeric:tabular-nums}
li{margin:6px 0}.notes{color:#555a66;font-size:.875rem}
@media print{body{padding:0}}
</style>
</head>
<body>
<h1>${escapeHtml(m.title)}</h1>
<p class="by">${escapeHtml(byline)}</p>
${list(m.summary)}
${m.tables.map(table).join("\n")}
<h2>What to do</h2>
${list(m.recommendations)}
<h2>How to read these numbers</h2>
<div class="notes">${list(m.notes)}</div>
</body>
</html>
`;
}
