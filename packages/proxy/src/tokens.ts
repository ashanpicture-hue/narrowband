import { Tiktoken } from "js-tiktoken/lite";
import cl100k_base from "js-tiktoken/ranks/cl100k_base";

let cachedEncoder: Tiktoken | null = null;

/**
 * Returns a cached cl100k_base encoder instance.
 */
function getEncoder(): Tiktoken {
  if (!cachedEncoder) {
    cachedEncoder = new Tiktoken(cl100k_base);
  }
  return cachedEncoder;
}

/**
 * Counts approximate tokens in a string using cl100k_base.
 */
export function countTokens(text: string): number {
  if (!text) return 0;
  return getEncoder().encode(text).length;
}

/**
 * Counts approximate tokens of a JSON-serializable value as the client receives it.
 */
export function countJsonTokens(value: unknown): number {
  return countTokens(JSON.stringify(value) ?? "");
}

/**
 * The part of a tools/list result the model reads. Clients pass on the name, description
 * and inputSchema, so icons, titles, annotations and output schemas are not counted.
 */
export function modelView(tools: unknown): { tools: Record<string, unknown>[] } {
  const list = Array.isArray(tools) ? (tools as Record<string, unknown>[]) : [];
  return {
    tools: list.map((t) => ({ name: t?.name, description: t?.description, inputSchema: t?.inputSchema })),
  };
}

const EXACT_LIMIT = 100_000;
const SAMPLE_CHARS = 20_000;

/**
 * Exact for strings up to 100k chars; for larger strings, samples the head and
 * tail and scales. Used for logging so a huge payload never stalls the proxy.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  if (text.length <= EXACT_LIMIT) return countTokens(text);
  const head = text.slice(0, SAMPLE_CHARS);
  const tail = text.slice(-SAMPLE_CHARS);
  const perChar = (countTokens(head) + countTokens(tail)) / (head.length + tail.length);
  return Math.round(perChar * text.length);
}

export function estimateJsonTokens(value: unknown): number {
  return estimateTokens(JSON.stringify(value) ?? "");
}

/**
 * Returns the exact token count when it is <= cap. When the text is clearly
 * larger than cap, returns a value > cap without encoding the whole string.
 */
export function countTokensCapped(text: string, cap: number): number {
  if (!text) return 0;
  const probe = Math.max(cap, 1) * 16;
  if (text.length > probe && countTokens(text.slice(0, probe)) > cap) {
    return cap + 1;
  }
  return countTokens(text);
}
