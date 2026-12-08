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

/**
 * Every `{ … }` in the text, matched by brace depth.
 *
 * String literals are skipped so a brace inside a quoted value does not end
 * the object early. All of them are returned, not just the first: a reply can
 * contain an example of the shape before the real answer, and the example
 * must not swallow the answer.
 */
function allBalancedObjects(text: string): string[] {
  const out: string[] = [];

  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;

  for (let index = 0; index < text.length; index += 1) {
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

    if (char === "{") {
      if (depth === 0) start = index;
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0 && start !== -1) {
        out.push(text.slice(start, index + 1));
        start = -1;
      }
    }
  }

  return out;
}

/**
 * Every JSON value that could plausibly be in this text.
 *
 * Fenced blocks come first, then the text as a whole, then each balanced
 * object in turn. Callers validate each candidate against a schema, so a
 * schema-shaped example earlier in the reply is rejected on its own merits
 * rather than hiding the real answer behind it.
 */
export function extractJsonCandidates(text: string): unknown[] {
  const trimmed = (text ?? "").trim();
  if (!trimmed) return [];

  const blocks: string[] = [];

  // Fenced blocks, with or without a language tag.
  const fencePattern = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = fencePattern.exec(trimmed)) !== null) {
    const block = match[1]?.trim();
    if (block) blocks.push(block);
  }

  const raw: string[] = [...blocks, trimmed];

  const parsed: unknown[] = [];
  for (const candidate of raw) {
    try {
      parsed.push(JSON.parse(candidate));
      continue;
    } catch {
      // Not a bare JSON document — look inside it.
    }
    for (const balanced of allBalancedObjects(candidate)) {
      try {
        parsed.push(JSON.parse(balanced));
      } catch {
        // Keep looking.
      }
    }
  }

  return parsed;
}

/** Pull the first JSON value out of a blob of text. */
export function extractJsonObject(text: string): unknown {
  const candidates = extractJsonCandidates(text);
  return candidates.length > 0 ? candidates[0] : null;
}

/**
 * Turn an agent's answer into a validated object.
 *
 * `data` is the provider's structured output when there was any. `reply` is
 * the raw text, which we mine for JSON when structured output was missing.
 *
 * Every candidate in the reply is tried in turn, because a model often
 * writes an example of the expected shape before its actual answer.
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
    for (const candidate of extractJsonCandidates(reply)) {
      const parsed = schema.safeParse(candidate);
      if (parsed.success) return parsed.data;
    }
  }

  return null;
}
