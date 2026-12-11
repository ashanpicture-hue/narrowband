import { useState, type ReactNode } from "react";
import { ChevronDown, TrendingDown, X } from "lucide-react";
import Gauge from "./Gauge";

const fmt = (n: number) => n.toLocaleString("en-US");
const ORANGE = "#ef4d23";

// Example numbers, same as the meter and story below: five servers, 300 issues at ~70 tokens each.
const VIEWS = {
  definitions: { label: "Definitions", before: 44980, after: 6110, note: "Compared to no proxy, 5 servers" },
  responses: { label: "Responses", before: 21000, after: 1750, note: "Compared to uncapped, 300 issues" },
} as const;
type ViewKey = keyof typeof VIEWS;

function Toggle<T extends string>({ items, value, onChange }: { items: { key: T; label: string }[]; value: T; onChange: (k: T) => void }) {
  return (
    <div className="mt-4 flex rounded-full bg-neutral-100 p-1" role="group">
      {items.map((it) => (
        <button
          key={it.key}
          type="button"
          aria-pressed={value === it.key}
          onClick={() => onChange(it.key)}
          className={`flex-1 rounded-full px-3 py-1.5 text-[12px] font-medium transition-colors ${
            value === it.key ? "bg-white text-neutral-900 shadow-sm" : "text-neutral-500 hover:text-neutral-800"
          }`}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

const Card = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <div className={`rounded-2xl bg-white p-5 text-left ${className}`}>{children}</div>
);

function Select({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="mb-1 text-[12px] text-neutral-700">{label}</div>
      <button type="button" className="flex w-full items-center justify-between rounded-lg border border-neutral-200 px-3 py-2 text-[13px] text-neutral-900">
        {value}
        <ChevronDown className="h-4 w-4 text-neutral-500" />
      </button>
    </div>
  );
}

function Field({ label, id, value }: { label: string; id: string; value: number }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[12px] text-neutral-700">{label}</label>
      <div className="flex items-center gap-2 rounded-lg border border-neutral-200 px-3 py-2 text-[13px] focus-within:border-neutral-400">
        <span className="text-neutral-400">#</span>
        <input id={id} defaultValue={value} inputMode="numeric" className="w-full bg-transparent tabular-nums outline-none" />
      </div>
    </div>
  );
}

export default function DashboardPreview() {
  const [view, setView] = useState<ViewKey>("definitions");
  const [tools, setTools] = useState<"allowed" | "denied">("allowed");
  const v = VIEWS[view];
  const saved = v.before - v.after;
  const pct = Math.round((saved / v.before) * 100);

  return (
    <div className="px-3 sm:px-4">
      <div className="mx-auto w-full max-w-[880px] rounded-3xl bg-[#f5f2ee] p-4 sm:p-6">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
          <Card>
            <div className="flex items-center justify-between text-[13px]">
              <span className="font-medium text-[#ef4d23]">Tokens per turn</span>
              <span className="text-neutral-500">Example setup</span>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-[28px] font-semibold tabular-nums leading-none">{fmt(v.after)}</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-medium text-green-700 tabular-nums">
                <TrendingDown className="h-3 w-3" /> -{fmt(saved)} ({pct}%)
              </span>
            </div>
            <p className="mt-1 text-[12px] text-neutral-500">{v.note}</p>
            <p className="mb-2 mt-5 text-center text-[12px] text-neutral-700">Context reclaimed</p>
            <Gauge value={pct} showLabels min={fmt(v.after)} max={fmt(v.before)} />
            <Toggle items={[{ key: "definitions", label: "Definitions" }, { key: "responses", label: "Responses" }]} value={view} onChange={setView} />
          </Card>

          <Card className="flex flex-col gap-3">
            <Select label="Apply budget to" value="All servers" />
            <Select label="When a response is over budget" value="Return first page" />
            <Field id="f-default" label="Default budget (tokens)" value={2000} />
            <Field id="f-pg" label="Postgres budget (tokens)" value={1000} />
            <div className="mt-auto flex items-center gap-4 pt-1">
              <button type="button" className="rounded-lg bg-[#ef4d23] px-5 py-2 text-[13px] font-medium text-white transition-transform active:scale-[0.98]">Save</button>
              <button type="button" className="text-[13px] text-neutral-700 underline underline-offset-2">Cancel</button>
              <button type="button" aria-label="Close" className="ml-auto text-neutral-400 hover:text-neutral-700"><X className="h-4 w-4" /></button>
            </div>
          </Card>

          <Card className="sm:col-span-2 lg:col-span-1">
            <div className="flex items-center justify-between text-[13px]">
              <span className="font-medium text-[#ef4d23]">Tools exposed</span>
              <span className="text-neutral-500">GitHub</span>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-[28px] font-semibold tabular-nums leading-none">{tools === "allowed" ? 5 : 3}</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-neutral-600 tabular-nums">
                {tools === "allowed" ? <><TrendingDown className="h-3 w-3" /> -3 (38%)</> : "hidden from model"}
              </span>
            </div>
            <p className="mt-1 text-[12px] text-neutral-500">Compared to allowing all 8</p>
            <p className="mb-2 mt-5 text-center text-[12px] text-neutral-700">Share of tools shown</p>
            <Gauge value={tools === "allowed" ? 62 : 38} color="#9ca3af" />
            <Toggle items={[{ key: "allowed", label: "Allowed" }, { key: "denied", label: "Denied" }]} value={tools} onChange={setTools} />
          </Card>
        </div>
      </div>
    </div>
  );
}
