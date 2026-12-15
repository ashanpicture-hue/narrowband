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
  return countTokens(JSON.stringify(value));
}
