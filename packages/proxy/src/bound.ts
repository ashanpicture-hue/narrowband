import type { ResolvedServerConfig } from "./config.js";
import { matchGlob } from "./slim.js";
import { countTokens, countTokensCapped, estimateTokens } from "./tokens.js";

export interface BoundResult {
  result: Record<string, unknown>;
  truncated: boolean;
}

const MAX_SCAN_CHARS = 1_000_000;
const MIN_BUDGET = 20;

function clampOversized(text: string): string {
  if (text.length <= MAX_SCAN_CHARS) return text;
  const half = MAX_SCAN_CHARS / 2;
  return `${text.slice(0, half)}\n… [narrowband: oversized payload cut ${(text.length - MAX_SCAN_CHARS).toLocaleString("en-US")} chars] …\n${text.slice(-half)}`;
}

function setOwn(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
}

/**
 * Largest prefix length whose token count is <= maxTokens. Grows the probe window
 * exponentially so only ~O(budget) characters are ever encoded, never the whole payload.
 */
function prefixLenForTokens(text: string, maxTokens: number): number {
  if (maxTokens <= 0) return 0;
  if (text.length <= maxTokens) return text.length;
  let good = 0;
  let hi = Math.min(text.length, maxTokens * 8);
  for (;;) {
    if (countTokens(text.slice(0, hi)) > maxTokens) break;
    if (hi === text.length) return text.length;
    good = hi;
    hi = Math.min(text.length, hi * 2);
  }
  let lo = good;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (countTokens(text.slice(0, mid)) <= maxTokens) lo = mid;
    else hi = mid - 1;
  }
  // Never end on half of a surrogate pair.
  if (lo > 0) {
    const code = text.charCodeAt(lo - 1);
    if (code >= 0xd800 && code <= 0xdbff) lo--;
  }
  return lo;
}

/** Same as prefixLenForTokens, measured from the end of the text. */
function suffixLenForTokens(text: string, maxTokens: number): number {
  if (maxTokens <= 0) return 0;
  if (text.length <= maxTokens) return text.length;
  const tail = (n: number) => text.slice(text.length - n);
  let good = 0;
  let hi = Math.min(text.length, maxTokens * 8);
  for (;;) {
    if (countTokens(tail(hi)) > maxTokens) break;
    if (hi === text.length) return text.length;
    good = hi;
    hi = Math.min(text.length, hi * 2);
  }
  let lo = good;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (countTokens(tail(mid)) <= maxTokens) lo = mid;
    else hi = mid - 1;
  }
  if (lo > 0) {
    const code = text.charCodeAt(text.length - lo);
    if (code >= 0xdc00 && code <= 0xdfff) lo--;
  }
  return lo;
}

function truncateStringToTokens(text: string, maxTokens: number): string {
  if (maxTokens <= 0) return "";
  if (countTokensCapped(text, maxTokens) <= maxTokens) return text;
  const lo = prefixLenForTokens(text, maxTokens);
  const kept = text.slice(0, lo);
  const dropped = text.length - lo;
  return `${kept}…[+${dropped} chars]`;
}

/**
 * Keeps the largest number of leading array items that fit within budget,
 * followed by a `_narrowband` note. Probes exponentially, then binary-searches.
 */
function boundArrayValue(arr: unknown[], budget: number): unknown[] {
  if (arr.length === 0) return arr;
  if (countTokensCapped(JSON.stringify(arr), budget) <= budget) return arr;

  const note = (n: number) => ({
    _narrowband: `kept ${n} of ${arr.length} items; ask for a narrower query or a specific page`,
  });
  const fits = (n: number) =>
    countTokensCapped(JSON.stringify([...arr.slice(0, n), note(n)]), budget) <= budget;

  let good = 0;
  let bad = arr.length; // the full array is already known not to fit
  let probe = 1;
  while (probe < bad) {
    if (fits(probe)) {
      good = probe;
      probe *= 2;
    } else {
      bad = probe;
      break;
    }
  }
  while (bad - good > 1) {
    const mid = Math.floor((good + bad) / 2);
    if (fits(mid)) good = mid;
    else bad = mid;
  }
  return [...arr.slice(0, good), note(good)];
}

function boundJsonArray(arr: unknown[], budget: number): string {
  return JSON.stringify(boundArrayValue(arr, budget));
}

function boundObjectValue(obj: Record<string, unknown>, budget: number): Record<string, unknown> {
  if (countTokensCapped(JSON.stringify(obj), budget) <= budget) {
    return obj;
  }

  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    const candidate: Record<string, unknown> = { ...out };
    setOwn(candidate, key, val);
    if (countTokensCapped(JSON.stringify(candidate), budget) <= budget) {
      setOwn(out, key, val);
      continue;
    }

    const used = countTokens(JSON.stringify(out));
    const remaining = Math.max(MIN_BUDGET, budget - used - 10);

    if (Array.isArray(val)) {
      setOwn(out, key, boundArrayValue(val, remaining));
    } else if (val !== null && typeof val === "object") {
      setOwn(out, key, boundObjectValue(val as Record<string, unknown>, remaining));
    } else if (typeof val === "string") {
      setOwn(out, key, truncateStringToTokens(val, remaining));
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
  const headBudget = Math.max(1, Math.floor(budget * 0.8));
  const tailBudget = Math.max(1, budget - headBudget);

  const headLen = prefixLenForTokens(text, headBudget);
  const head = text.slice(0, headLen);
  const rest = text.slice(headLen);
  const tailLen = suffixLenForTokens(rest, tailBudget);
  const tail = rest.slice(rest.length - tailLen);

  const totalTokens = estimateTokens(text);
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

function isTextItem(item: unknown): item is Record<string, unknown> & { text: string } {
  return (
    item !== null &&
    typeof item === "object" &&
    (item as Record<string, unknown>).type === "text" &&
    typeof (item as Record<string, unknown>).text === "string"
  );
}

/**
 * True when a tool's output must never be cut (e.g. file reads the model may edit).
 */
export function isBoundExcluded(
  toolName: string,
  config: Pick<ResolvedServerConfig, "boundExclude">
): boolean {
  return config.boundExclude.some((pat) => matchGlob(pat, toolName));
}

/**
 * Bounds a tools/call result object at the configured token budget.
 * `content` text items share the budget; `structuredContent` is bounded against
 * the full budget on its own (clients normally read one or the other).
 * Never truncates errors, excluded tools, or non-text content items.
 */
export function boundToolResult(
  result: Record<string, unknown>,
  toolName: string,
  config: ResolvedServerConfig
): BoundResult {
  if (!config.bound || result.isError === true || isBoundExcluded(toolName, config)) {
    return { result, truncated: false };
  }

  const budget = config.tools[toolName]?.maxResponseTokens ?? config.maxResponseTokens;
  if (budget === 0) {
    return { result, truncated: false };
  }

  let truncated = false;
  const next: Record<string, unknown> = { ...result };

  if (Array.isArray(result.content)) {
    let clamped = false;
    let content = (result.content as unknown[]).map((it) => {
      if (isTextItem(it) && it.text.length > MAX_SCAN_CHARS) {
        clamped = true;
        return { ...it, text: clampOversized(it.text) };
      }
      return it;
    });
    if (clamped) truncated = true;

    // Early-exit total: stops encoding as soon as the budget is exceeded.
    let total = 0;
    let over = false;
    for (const item of content) {
      if (!isTextItem(item)) continue;
      total += countTokensCapped(item.text, budget);
      if (total > budget) {
        over = true;
        break;
      }
    }

    if (over) {
      let remaining = budget;
      content = content.map((item) => {
        if (!isTextItem(item)) return item;
        const tokens = countTokensCapped(item.text, Math.max(remaining, 0));
        if (tokens <= remaining) {
          remaining -= tokens;
          return item;
        }
        const bounded = boundTextContent(item.text, Math.max(MIN_BUDGET, remaining));
        remaining = 0;
        truncated = true;
        return { ...item, text: bounded };
      });
    }

    if (clamped || over) next.content = content;
  }

  const sc = next.structuredContent;
  if (sc !== null && typeof sc === "object") {
    if (countTokensCapped(JSON.stringify(sc), budget) > budget) {
      next.structuredContent = Array.isArray(sc)
        ? boundArrayValue(sc, budget)
        : boundObjectValue(sc as Record<string, unknown>, budget);
      truncated = true;
    }
  }

  return {
    result: truncated ? next : result,
    truncated,
  };
}
