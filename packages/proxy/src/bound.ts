import type { ResolvedServerConfig } from "./config.js";
import { countTokens } from "./tokens.js";

export interface BoundResult {
  result: Record<string, unknown>;
  truncated: boolean;
}

const MAX_SCAN_CHARS = 1_000_000;

function clampOversized(text: string): string {
  if (text.length <= MAX_SCAN_CHARS) return text;
  const half = MAX_SCAN_CHARS / 2;
  return `${text.slice(0, half)}\n… [narrowband: oversized payload cut ${(text.length - MAX_SCAN_CHARS).toLocaleString("en-US")} chars] …\n${text.slice(-half)}`;
}

function truncateStringToTokens(text: string, maxTokens: number): string {
  if (maxTokens <= 0) return "";
  if (countTokens(text) <= maxTokens) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (countTokens(text.slice(0, mid)) <= maxTokens) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  const kept = text.slice(0, lo);
  const dropped = text.length - lo;
  return `${kept}…[+${dropped} chars]`;
}

/**
 * Binary-searches the maximum number of leading array items that fit within budget.
 */
function boundArrayValue(arr: unknown[], budget: number): unknown[] {
  if (arr.length === 0) return arr;
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const note = {
      _narrowband: `kept ${mid} of ${arr.length} items; ask for a narrower query or a specific page`,
    };
    if (countTokens(JSON.stringify([...arr.slice(0, mid), note])) <= budget) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  if (lo === arr.length) return arr;
  const finalNote = {
    _narrowband: `kept ${lo} of ${arr.length} items; ask for a narrower query or a specific page`,
  };
  return [...arr.slice(0, lo), finalNote];
}

function boundJsonArray(arr: unknown[], budget: number): string {
  return JSON.stringify(boundArrayValue(arr, budget));
}

function boundObjectValue(obj: Record<string, unknown>, budget: number): Record<string, unknown> {
  if (countTokens(JSON.stringify(obj)) <= budget) {
    return obj;
  }

  const out: Record<string, unknown> = {};
  const entries = Object.entries(obj);
  for (const [key, val] of entries) {
    const candidate = { ...out, [key]: val };
    if (countTokens(JSON.stringify(candidate)) <= budget) {
      out[key] = val;
      continue;
    }

    const used = countTokens(JSON.stringify(out));
    const remaining = Math.max(20, budget - used - 10);

    if (Array.isArray(val)) {
      out[key] = boundArrayValue(val, remaining);
    } else if (val !== null && typeof val === "object") {
      out[key] = boundObjectValue(val as Record<string, unknown>, remaining);
    } else if (typeof val === "string") {
      out[key] = truncateStringToTokens(val, remaining);
    } else {
      out._narrowband = `truncated remaining keys to fit ${budget} approx. tokens`;
      break;
    }
  }
  return out;
}

function boundJsonObject(obj: Record<string, unknown>, budget: number): string {
  return JSON.stringify(boundObjectValue(obj, budget));
}

function boundPlainText(text: string, budget: number): string {
  const totalTokens = countTokens(text);
  const headBudget = Math.max(1, Math.floor(budget * 0.8));
  const tailBudget = Math.max(1, budget - headBudget);

  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (countTokens(text.slice(0, mid)) <= headBudget) lo = mid;
    else hi = mid - 1;
  }
  const head = text.slice(0, lo);

  lo = 0;
  hi = text.length - head.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (countTokens(text.slice(text.length - mid)) <= tailBudget) lo = mid;
    else hi = mid - 1;
  }
  const tail = text.slice(text.length - lo);
  const cutTokens = Math.max(0, totalTokens - countTokens(head) - countTokens(tail));

  return `${head}\n… [narrowband: cut ${cutTokens.toLocaleString("en-US")} tokens from the middle] …\n${tail}`;
}

function boundTextContent(text: string, budget: number): string {
  const trimmed = text.trim();
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return boundJsonArray(parsed, budget);
      }
      if (parsed !== null && typeof parsed === "object") {
        return boundJsonObject(parsed as Record<string, unknown>, budget);
      }
    } catch {
      // Fall through to plain text bounding
    }
  }
  return boundPlainText(text, budget);
}

/**
 * Bounds a tools/call result object at the configured token budget.
 * Bounds both `content` text items and `structuredContent` if present.
 * Never truncates errors or non-text content items.
 */
export function boundToolResult(
  result: Record<string, unknown>,
  toolName: string,
  config: ResolvedServerConfig
): BoundResult {
  if (!config.bound || result.isError === true) {
    return { result, truncated: false };
  }

  const budget = config.tools[toolName]?.maxResponseTokens ?? config.maxResponseTokens;
  if (budget === 0) {
    return { result, truncated: false };
  }

  let truncated = false;
  let remainingBudget = budget;
  let nextResult: Record<string, unknown> = { ...result };

  if (Array.isArray(result.content)) {
    let clamped = false;
    const safe = (result.content as Record<string, unknown>[]).map((it) => {
      if (it.type === "text" && typeof it.text === "string" && it.text.length > MAX_SCAN_CHARS) {
        clamped = true;
        return { ...it, text: clampOversized(it.text) };
      }
      return it;
    });
    if (clamped) {
      nextResult = { ...nextResult, content: safe };
      truncated = true;
    }

    const content = nextResult.content as Record<string, unknown>[];
    let totalTextTokens = 0;
    for (const item of content) {
      if (item.type === "text" && typeof item.text === "string") {
        totalTextTokens += countTokens(item.text);
      }
    }

    if (totalTextTokens > remainingBudget) {
      nextResult.content = content.map((item) => {
        if (item.type !== "text" || typeof item.text !== "string") {
          return item;
        }
        const itemTokens = countTokens(item.text);
        if (itemTokens <= remainingBudget) {
          remainingBudget -= itemTokens;
          return item;
        }
        const boundedText = boundTextContent(item.text, Math.max(20, remainingBudget));
        remainingBudget = 0;
        truncated = true;
        return { ...item, text: boundedText };
      });
    } else {
      remainingBudget = Math.max(0, remainingBudget - totalTextTokens);
    }
  }

  if (nextResult.structuredContent !== null && typeof nextResult.structuredContent === "object") {
    const scTokens = countTokens(JSON.stringify(nextResult.structuredContent));
    if (scTokens > remainingBudget) {
      const scBudget = Math.max(20, remainingBudget);
      nextResult.structuredContent = Array.isArray(nextResult.structuredContent)
        ? boundArrayValue(nextResult.structuredContent, scBudget)
        : boundObjectValue(nextResult.structuredContent as Record<string, unknown>, scBudget);
      truncated = true;
    }
  }

  return {
    result: truncated ? nextResult : result,
    truncated,
  };
}
