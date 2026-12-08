/**
 * Integrity tests.
 *
 * The integrity pass is what makes BuyWise's no-fabrication promise
 * mechanical: a report may only show prices, quotes and links that a tool
 * actually returned. These tests pin that behaviour down with a catalogue
 * built by hand, so they need no API key, no network and no database.
 *
 * Run with: npm test
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  collectSourceIds,
  makeCatalogue,
  pruneSourceIds,
  stripUnverifiedUrls,
  verifyAlternativeUrls,
  verifyOfferUrls,
} from "../lib/report.js";
import { extractJsonCandidates, extractStructured } from "../lib/structured.js";
import type { ResearchReport } from "../lib/schemas.js";

/* -------------------------------------------------------------------------- */
/* Fixtures                                                                     */
/* -------------------------------------------------------------------------- */

const CATALOGUE_URL = "https://shop.example.com/p/1";

const catalogue = makeCatalogue(
  [CATALOGUE_URL, "https://shop.example.com/p/2", "https://en.wikipedia.org/wiki/Samsung_Galaxy_(phone)"],
  [
    ["s1", CATALOGUE_URL],
    ["s2", "https://shop.example.com/p/2"],
  ],
);

function reportFixture(): ResearchReport {
  return {
    productUrl: "https://shop.example.com/p/1",
    canonicalUrl: "https://shop.example.com/p/1",
    retailer: "shop.example.com",
    identity: {
      canonicalName: "A Product",
      brand: "A",
      model: "1",
      category: "Test",
      summary: "A product used to test the integrity pass.",
      variant: null,
      specs: [],
      matchConfidence: 0.8,
      matchNotes: "Matched exactly.",
      unresolved: [],
      sourceIds: ["s1"],
    },
    prices: {
      offers: [
        {
          retailer: "Shop",
          url: CATALOGUE_URL,
          price: 100,
          currency: "USD",
          condition: "new",
          shipping: 0,
          availability: "in_stock",
          verified: true,
          matchConfidence: 0.9,
          lastChecked: "2026-12-08T10:00:00.000Z",
          sourceIds: ["s1"],
        },
      ],
      lowestPrice: 100,
      lowestOfferRetailer: "Shop",
      highestPrice: 100,
      comparableOfferCount: 1,
      priceRangeIsMeaningful: true,
      notes: [],
      missing: [],
      sourceIds: ["s1"],
    },
    reviews: {
      themes: [
        {
          theme: "Battery",
          sentiment: "negative",
          sourceCount: 2,
          mentionCount: 7,
          isRecurring: true,
          isIsolated: false,
          evidence: [
            { sourceId: "s1", quote: "Battery drains fast.", rating: 2 },
            { sourceId: "s2", quote: "Battery is poor.", rating: 3 },
          ],
          summary: "Owners report short battery life.",
        },
      ],
      averageRating: 3.5,
      ratingCount: 10,
      sourceCount: 2,
      coverageGaps: [],
      notes: [],
      sourceIds: ["s1", "s2"],
    },
    reality: {
      claims: [
        {
          claim: "Lasts two days",
          verdict: "contradicted",
          confidence: 0.7,
          evidence: [
            { statement: "Owners report one day.", sourceIds: ["s1"], conditions: "Normal use" },
          ],
          reasoning: "Owners contradict the claim.",
          caveat: null,
        },
      ],
      checkedCount: 1,
      uncheckableClaims: [],
      conflicts: [],
      sourceIds: ["s1"],
    },
    alternatives: {
      alternatives: [
        {
          name: "A Competitor",
          url: "https://shop.example.com/p/2",
          price: 90,
          currency: "USD",
          retailer: "Shop",
          reason: "Cheaper and comparable.",
          tradeoff: "Less storage.",
          matchConfidence: 0.75,
          sourceIds: ["s2"],
        },
      ],
      category: "Test",
      notes: [],
      sourceIds: ["s2"],
    },
    decision: {
      verdict: "buy_with_caution",
      headline: "Buy it, with a reservation.",
      summary: "A summary.",
      confidence: 0.6,
      pros: ["Cheap"],
      cons: ["Poor battery"],
      keyRisks: ["Battery"],
      priceVerdict: "A price verdict.",
      recommendation: "A recommendation.",
      gaps: [],
      sourceIds: ["s1"],
    },
    sources: [],
    completedAt: "2026-12-08T10:05:00.000Z",
    costUsd: 0.2,
    lookups: 12,
    credits: 14,
  };
}

/* -------------------------------------------------------------------------- */
/* Prose URLs                                                                   */
/* -------------------------------------------------------------------------- */

test("a URL the catalogue never returned is removed from the prose", () => {
  const { value, removed } = stripUnverifiedUrls(
    { summary: "See https://made-up.example/deal for the price." },
    catalogue,
  );

  assert.deepEqual(removed, ["https://made-up.example/deal"]);
  assert.equal(
    (value as { summary: string }).summary,
    "See [link removed: no matching source] for the price.",
  );
});

test("a URL the catalogue knows stays in the prose", () => {
  const { value, removed } = stripUnverifiedUrls({ summary: `See ${CATALOGUE_URL}.` }, catalogue);

  assert.deepEqual(removed, []);
  assert.equal((value as { summary: string }).summary, `See ${CATALOGUE_URL}.`);
});

test("a catalogue URL with parentheses in it is not mistaken for a shorter URL", () => {
  const url = "https://en.wikipedia.org/wiki/Samsung_Galaxy_(phone)";
  const { value, removed } = stripUnverifiedUrls({ summary: `See ${url} for detail.` }, catalogue);

  assert.deepEqual(removed, []);
  assert.equal((value as { summary: string }).summary, `See ${url} for detail.`);
});

test("a URL wrapped in prose parentheses keeps its own parentheses", () => {
  const { value } = stripUnverifiedUrls({ summary: `Read (${CATALOGUE_URL}) first.` }, catalogue);

  assert.equal((value as { summary: string }).summary, `Read (${CATALOGUE_URL}) first.`);
});

/* -------------------------------------------------------------------------- */
/* Citations                                                                    */
/* -------------------------------------------------------------------------- */

test("a citation the catalogue does not know is dropped", () => {
  const pruned = pruneSourceIds(reportFixture(), new Set(["s1"]));

  assert.deepEqual(pruned.reviews.themes[0].evidence.map((item) => item.sourceId), ["s1"]);
  assert.deepEqual(pruned.alternatives.alternatives[0].sourceIds, []);
});

test("a theme with no surviving evidence is not shown at all", () => {
  const pruned = pruneSourceIds(reportFixture(), new Set<string>());

  assert.equal(pruned.reviews.themes.length, 0);
});

test("a theme's corroboration is recounted from the evidence that survived", () => {
  const pruned = pruneSourceIds(reportFixture(), new Set(["s1"]));

  const theme = pruned.reviews.themes[0];
  assert.equal(theme.sourceCount, 1);
  assert.equal(theme.isRecurring, false);
  assert.equal(theme.isIsolated, true);
});

test("claim evidence that cites nothing is removed, not left uncited", () => {
  const pruned = pruneSourceIds(reportFixture(), new Set<string>());

  assert.deepEqual(pruned.reality.claims[0].evidence, []);
});

test("every id-bearing field is collected, including nested evidence", () => {
  const ids = collectSourceIds(reportFixture());

  assert.deepEqual(ids, ["s1", "s2"]);
});

/* -------------------------------------------------------------------------- */
/* Prices                                                                       */
/* -------------------------------------------------------------------------- */

test("an offer whose page was never retrieved is removed", () => {
  const report = reportFixture();
  report.prices.offers.push({
    ...report.prices.offers[0],
    url: "https://never-returned.example/p/9",
    sourceIds: [],
  });

  const verified = verifyOfferUrls(report, catalogue);

  assert.equal(verified.prices.offers.length, 1);
  assert.match(verified.prices.notes.join(" "), /removed because no source page was recorded/);
});

test("an offer whose page is known but uncited loses its verified flag", () => {
  const report = reportFixture();
  report.prices.offers[0].sourceIds = ["s2"];

  const verified = verifyOfferUrls(report, catalogue);

  assert.equal(verified.prices.offers.length, 1);
  assert.equal(verified.prices.offers[0].verified, false);
  assert.match(verified.prices.notes.join(" "), /marked unverified/);
});

test("the cheapest price is recomputed after a listing is removed", () => {
  const report = reportFixture();
  report.prices.offers.push({
    ...report.prices.offers[0],
    retailer: "Cheapest Shop",
    url: "https://never-returned.example/p/9",
    price: 50,
    sourceIds: [],
  });

  const verified = verifyOfferUrls(report, catalogue);

  assert.equal(verified.prices.lowestPrice, 100);
  assert.equal(verified.prices.lowestOfferRetailer, "Shop");
  assert.equal(verified.prices.comparableOfferCount, 1);
});

test("an alternative whose page was never retrieved is removed", () => {
  const report = reportFixture();
  report.alternatives.alternatives[0].url = "https://never-returned.example/alt";

  const verified = verifyAlternativeUrls(report, catalogue);

  assert.equal(verified.alternatives.alternatives.length, 0);
  assert.match(verified.alternatives.notes.join(" "), /removed because no source page was recorded/);
});

/* -------------------------------------------------------------------------- */
/* Structured output recovery                                                   */
/* -------------------------------------------------------------------------- */

test("a real answer behind an echoed example is still found", () => {
  const reply = [
    "Here is an example of the shape:",
    "```json",
    '{"headline": "example", "confidence": 0.1}',
    "```",
    "And the actual answer:",
    "```json",
    '{"headline": "the real one", "confidence": 0.9, "recommendation": "buy it"}',
    "```",
  ].join("\n");

  // The schema needs a field the example does not have, which is what makes
  // the example rejectable and the real answer findable.
  const schema = {
    safeParse: (value: unknown) =>
      typeof value === "object" &&
      value !== null &&
      "headline" in value &&
      "confidence" in value &&
      "recommendation" in value
        ? { success: true, data: value }
        : { success: false, error: null },
  } as never;

  const parsed = extractStructured(undefined, reply, schema) as { headline: string } | null;

  assert.ok(parsed);
  assert.equal(parsed.headline, "the real one");
});

test("prose containing a brace before the answer does not hide the answer", () => {
  const reply = 'Use the {id} field. {"headline": "found it", "confidence": 0.5}';

  const schema = {
    safeParse: (value: unknown) =>
      typeof value === "object" && value !== null && "headline" in value
        ? { success: true, data: value }
        : { success: false, error: null },
  } as never;

  const parsed = extractStructured(undefined, reply, schema) as { headline: string } | null;

  assert.ok(parsed);
  assert.equal(parsed.headline, "found it");
});

test("a reply with no usable JSON yields nothing rather than a guess", () => {
  const schema = {
    safeParse: () => ({ success: false, error: null }),
  } as never;

  assert.equal(extractStructured(undefined, "I could not research this.", schema), null);
  assert.equal(extractStructured(undefined, "", schema), null);
});

test("every balanced object in a reply is offered as a candidate", () => {
  const candidates = extractJsonCandidates('{"a": 1} and then {"b": 2}');

  assert.equal(candidates.length, 2);
  assert.deepEqual(candidates[0], { a: 1 });
  assert.deepEqual(candidates[1], { b: 2 });
});
