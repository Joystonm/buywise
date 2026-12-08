/**
 * Structured output recovery.
 *
 * We ask every research agent for a structured result, but we do not trust
 * that the request was honoured: the model provider may not support the
 * structured-output mode we asked for, the turn may have been interrupted, or
 * the model may have answered in prose.
 *
 * This module takes whatever came back and tries hard to turn it into the
 * shape we asked for — and returns `null` when it cannot. It never invents
 * fields, never coerces a missing number into a guess, and never relaxes the
 * schema. A `null` here means "this agent produced nothing usable", which the
 * orchestrator reports as a gap rather than papering over.
 */

import type { z } from "zod";

/** Pull the first balanced JSON object out of a blob of text. */
export function extractJsonObject(text: string): unknown {
  const trimmed = (text ?? "").trim();
  if (!trimmed) return null;

  // A fenced block, with or without a language tag.
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [fence?.[1]?.trim(), trimmed].filter(
    (value): value is string => Boolean(value),
  );

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // Not a bare JSON document — try the balanced-brace scan below.
    }
  }

  for (const candidate of candidates) {
    const balanced = firstBalancedObject(candidate);
    if (!balanced) continue;
    try {
      return JSON.parse(balanced);
    } catch {
      // Keep looking.
    }
  }

  return null;
}

/**
 * The first `{ … }` in the text, matched by brace depth.
 *
 * String literals are skipped so a brace inside a quoted value does not end
 * the object early.
 */
function firstBalancedObject(text: string): string | null {
  const start = text.indexOf("{");
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = start; index < text.length; index += 1) {
    const char = text[index];

    if (escaped) {
      escaped = false;
      continue;
    }
    if (char === "\\") {
      escaped = true;
      continue;
    }
    if (char === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return text.slice(start, index + 1);
    }
  }

  return null;
}

/**
 * Turn an agent's answer into a validated object.
 *
 * `data` is the provider's structured output when there was any. `reply` is
 * the raw text, which we mine for JSON when structured output was missing.
 */
export function extractStructured<T>(
  data: unknown,
  reply: string | undefined | null,
  schema: z.ZodType<T>,
): T | null {
  if (data !== undefined && data !== null) {
    const parsed = schema.safeParse(data);
    if (parsed.success) return parsed.data;
  }

  if (reply) {
    const candidate = extractJsonObject(reply);
    if (candidate !== null) {
      const parsed = schema.safeParse(candidate);
      if (parsed.success) return parsed.data;
    }
  }

  return null;
}
