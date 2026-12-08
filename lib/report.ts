/**
 * Report assembly helpers.
 *
 * Two jobs:
 *
 *  1. Honest fallbacks. When an agent fails or returns nothing usable, the
 *     report still has to be a valid document — but an empty section with a
 *     note saying why it is empty, never a plausible-looking guess.
 *
 *  2. The final integrity pass. Before a report is persisted we check every
 *     URL that appears in it against the source catalogue. A URL that no tool
 *     ever returned cannot be shown to the reader, so it is removed.
 */

import type {
  Alternatives,
  FinalReport,
  PriceComparison,
  RealityCheck,
  ResearchReport,
  ReviewAnalysis,
} from "./schemas.js";
import { knownUrls, listSources, normalizeUrl } from "./sources.js";

/* -------------------------------------------------------------------------- */
/* Honest fallbacks                                                            */
/* -------------------------------------------------------------------------- */

export function emptyPrices(reason: string): PriceComparison {
  return {
    offers: [],
    lowestPrice: null,
    lowestOfferRetailer: null,
    highestPrice: null,
    comparableOfferCount: 0,
    priceRangeIsMeaningful: false,
    notes: [reason],
    missing: [],
    sourceIds: [],
  };
}

export function emptyReviews(reason: string): ReviewAnalysis {
  return {
    themes: [],
    averageRating: null,
    ratingCount: null,
    sourceCount: 0,
    coverageGaps: [reason],
    notes: [reason],
    sourceIds: [],
  };
}

export function emptyReality(reason: string): RealityCheck {
  return {
    claims: [],
    checkedCount: 0,
    uncheckableClaims: [reason],
    conflicts: [],
    sourceIds: [],
  };
}

export function emptyAlternatives(reason: string): Alternatives {
  return {
    alternatives: [],
    category: null,
    notes: [reason],
    sourceIds: [],
  };
}

export function emptyDecision(reason: string): FinalReport {
  return {
    verdict: "insufficient_evidence",
    headline: "There is not enough evidence to recommend buying this.",
    summary: reason,
    confidence: 0,
    pros: [],
    cons: [],
    keyRisks: [],
    priceVerdict: reason,
    recommendation:
      "No recommendation can be made from the research that completed. Try again, or look at the gaps listed above.",
    gaps: [reason],
    sourceIds: [],
  };
}

/* -------------------------------------------------------------------------- */
/* The integrity pass                                                          */
/* -------------------------------------------------------------------------- */

/**
 * Fields that hold structured URLs or identifiers rather than prose.
 *
 * `url` is here because offer and alternative URLs are checked separately and
 * strictly — see `verifyOfferUrls` and `verifyAlternativeUrls`. A structured
 * URL is never left as prose, and never survives without a catalogue page
 * behind it.
 */
const STRUCTURED_KEYS = new Set(["productUrl", "canonicalUrl", "url", "id", "tool"]);

/**
 * A URL in running text.
 *
 * Parentheses are part of the match so that a real URL such as
 * `…/Samsung_Galaxy_(phone)` is not cut in half; unbalanced closing
 * parentheses are trimmed back off afterwards.
 */
const URL_PATTERN = /https?:\/\/[^\s<>"']+/gi;

/** Drop trailing punctuation and unbalanced closing parentheses. */
function trimUrlCandidate(raw: string): string {
  let url = raw.replace(/[.,;:!?]+$/, "");
  while (url.endsWith(")") && countOf(url, ")") > countOf(url, "(")) {
    url = url.slice(0, -1);
  }
  return url;
}

function countOf(text: string, character: string): number {
  let count = 0;
  for (const char of text) if (char === character) count += 1;
  return count;
}

/**
 * The catalogue, as the integrity pass needs it.
 *
 * Passing it in rather than reaching for the database keeps this logic
 * testable: a test can build a catalogue of three URLs and check what
 * survives, without touching the real source ledger.
 */
export type Catalogue = {
  /** Every URL the catalogue knows, normalised. */
  urls: Set<string>;
  /** Source id to the URL that source points at. */
  byId: Map<string, string>;
};

/** Build a catalogue from raw URLs and id-to-URL pairs. */
export function makeCatalogue(
  urls: Iterable<string> = [],
  byId: Iterable<[string, string]> = [],
): Catalogue {
  const set = new Set<string>();
  for (const url of urls) {
    const normalized = normalizeUrl(url);
    set.add(normalized);
    set.add(normalized.replace(/\/$/, ""));
  }
  return { urls: set, byId: new Map(byId) };
}

/** The real catalogue, read from the source ledger. */
function dbCatalogue(): Catalogue {
  const byId = new Map<string, string>();
  for (const source of listSources()) {
    byId.set(source.id, normalizeUrl(source.url).replace(/\/$/, ""));
  }
  return makeCatalogue(knownUrls(), byId);
}

/**
 * Is this URL one the catalogue knows?
 *
 * Returns the catalogue's own spelling when it is known, so the report shows
 * the URL that was actually retrieved rather than the agent's rendering of it.
 */
function resolveKnownUrl(raw: string, catalogue: Catalogue): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const normalized = normalizeUrl(trimmed);
  if (catalogue.urls.has(trimmed) || catalogue.urls.has(normalized)) return trimmed;

  // The match may have been cut short by punctuation. Extend it if the
  // catalogue holds a page that continues exactly where it stops.
  for (const candidate of catalogue.urls) {
    if (!candidate.startsWith(normalized)) continue;
    const rest = candidate.slice(normalized.length);
    if (rest === "" || "/?#".includes(rest[0])) return candidate;
  }

  return null;
}

/**
 * Replace any URL in the report's prose that the catalogue does not know.
 *
 * Agents may only cite URLs that a tool actually returned. A URL that appears
 * in prose but not in the catalogue was written from memory, so it is removed
 * rather than shown to the reader.
 */
export function stripUnverifiedUrls<T>(
  value: T,
  catalogue: Catalogue = dbCatalogue(),
): { value: T; removed: string[] } {
  const removed: string[] = [];

  const walk = (node: unknown, key: string | null): unknown => {
    if (typeof node === "string") {
      if (key && STRUCTURED_KEYS.has(key)) return node;
      return node.replace(URL_PATTERN, (match) => {
        const trimmed = trimUrlCandidate(match);
        const suffix = match.slice(trimmed.length);
        if (resolveKnownUrl(trimmed, catalogue)) return trimmed + suffix;
        removed.push(trimmed);
        return "[link removed: no matching source]" + suffix;
      });
    }

    if (Array.isArray(node)) return node.map((item) => walk(item, key));

    if (node && typeof node === "object") {
      const out: Record<string, unknown> = {};
      for (const [childKey, childValue] of Object.entries(node)) {
        out[childKey] = walk(childValue, childKey);
      }
      return out;
    }

    return node;
  };

  return { value: walk(value, null) as T, removed: [...new Set(removed)] };
}

/**
 * Drop every citation the catalogue does not know.
 *
 * An id that no research tool minted cannot point at a real page, so it is
 * removed from the report. Evidence that rests entirely on such an id is
 * removed as well.
 */
export function pruneSourceIds(report: ResearchReport, kept: Set<string>): ResearchReport {
  const keep = (ids: string[]) => ids.filter((id) => kept.has(id));

  const identity = { ...report.identity, sourceIds: keep(report.identity.sourceIds) };

  const prices = {
    ...report.prices,
    sourceIds: keep(report.prices.sourceIds),
    offers: report.prices.offers.map((offer) => ({
      ...offer,
      sourceIds: keep(offer.sourceIds),
    })),
  };

  // A theme is only worth showing if something that survived the catalogue
  // check still points at it. A theme whose every citation was invented is
  // dropped rather than shown as an uncited summary.
  const themes = report.reviews.themes
    .map((theme) => {
      const evidence = theme.evidence.filter((item) => kept.has(item.sourceId));
      const sourceCount = new Set(evidence.map((item) => item.sourceId)).size;
      return {
        ...theme,
        evidence,
        sourceCount,
        isRecurring: sourceCount >= 2,
        isIsolated: sourceCount <= 1,
      };
    })
    .filter((theme) => theme.evidence.length > 0);

  const reviewSourceIds = new Set<string>([
    ...keep(report.reviews.sourceIds),
    ...themes.flatMap((theme) => theme.evidence.map((item) => item.sourceId)),
  ]);

  const reviews = {
    ...report.reviews,
    sourceIds: [...reviewSourceIds],
    sourceCount: reviewSourceIds.size,
    themes,
  };

  // A claim's evidence only counts if it still cites something. An evidence
  // entry with no citation left is a statement presented as checked without
  // a source, so it goes.
  const reality = {
    ...report.reality,
    sourceIds: keep(report.reality.sourceIds),
    claims: report.reality.claims.map((claim) => ({
      ...claim,
      evidence: claim.evidence
        .map((evidence) => ({ ...evidence, sourceIds: keep(evidence.sourceIds) }))
        .filter((evidence) => evidence.sourceIds.length > 0),
    })),
  };

  const alternatives = {
    ...report.alternatives,
    sourceIds: keep(report.alternatives.sourceIds),
    alternatives: report.alternatives.alternatives.map((alternative) => ({
      ...alternative,
      sourceIds: keep(alternative.sourceIds),
    })),
  };

  const decision = { ...report.decision, sourceIds: keep(report.decision.sourceIds) };

  return { ...report, identity, prices, reviews, reality, alternatives, decision };
}

/**
 * Is this offer backed by a citation that points at its own page?
 *
 * "Verified" means we can name the page the price came from — not merely
 * that some page was retrieved during the run.
 */
function offerIsBackedBySource(
  offer: { url: string; sourceIds: string[] },
  catalogue: Catalogue,
): boolean {
  const offerUrl = normalizeUrl(offer.url.trim()).replace(/\/$/, "");
  for (const id of offer.sourceIds) {
    const sourceUrl = catalogue.byId.get(id);
    if (!sourceUrl) continue;
    if (sourceUrl.replace(/\/$/, "") === offerUrl) return true;
  }
  return false;
}

/**
 * Recompute the price summary from the listings that survived.
 *
 * The agent's own arithmetic is not trusted here: if the cheapest listing was
 * removed, the report must not go on calling it the cheapest.
 */
function recomputePriceAggregates(
  offers: PriceComparison["offers"],
  previous: PriceComparison,
): Partial<PriceComparison> {
  const priced = offers.filter(
    (offer): offer is PriceComparison["offers"][number] & { price: number } =>
      typeof offer.price === "number",
  );

  if (priced.length === 0) {
    return {
      lowestPrice: null,
      lowestOfferRetailer: null,
      highestPrice: null,
      comparableOfferCount: 0,
      priceRangeIsMeaningful: false,
    };
  }

  const verified = priced.filter((offer) => offer.verified);
  const basis = verified.length > 0 ? verified : priced;

  let lowest = basis[0];
  let highest = basis[0];
  for (const offer of basis) {
    if (offer.price < lowest.price) lowest = offer;
    if (offer.price > highest.price) highest = offer;
  }

  return {
    lowestPrice: lowest.price,
    lowestOfferRetailer: lowest.retailer || null,
    highestPrice: highest.price,
    comparableOfferCount: Math.min(previous.comparableOfferCount, priced.length),
    priceRangeIsMeaningful: previous.priceRangeIsMeaningful && basis.length >= 2,
  };
}

/**
 * Check every listing against the catalogue.
 *
 * A price that no tool ever saw is a fabricated price, so a listing whose URL
 * is not in the catalogue is removed rather than shown. A listing whose page
 * is known but which cites no source for that page keeps its place but loses
 * the verified flag.
 */
export function verifyOfferUrls(
  report: ResearchReport,
  catalogue: Catalogue = dbCatalogue(),
): ResearchReport {
  const notes = [...report.prices.notes];
  let dropped = 0;
  let demoted = 0;

  const offers = report.prices.offers.flatMap((offer) => {
    if (!resolveKnownUrl(offer.url, catalogue)) {
      dropped += 1;
      return [];
    }
    if (!offerIsBackedBySource(offer, catalogue)) {
      demoted += 1;
      return [{ ...offer, verified: false }];
    }
    return [offer];
  });

  if (dropped > 0) {
    notes.push(
      `${dropped} listing${dropped === 1 ? "" : "s"} ${
        dropped === 1 ? "was" : "were"
      } removed because no source page was recorded for ${dropped === 1 ? "it" : "them"}.`,
    );
  }

  if (demoted > 0) {
    notes.push(
      `${demoted} offer${demoted === 1 ? "" : "s"} could not be tied to a source page and ${
        demoted === 1 ? "is" : "are"
      } marked unverified.`,
    );
  }

  return {
    ...report,
    prices: {
      ...report.prices,
      ...recomputePriceAggregates(offers, report.prices),
      offers,
      notes,
    },
  };
}

/**
 * Check every alternative against the catalogue.
 *
 * An alternative is a product the reader may go and buy, so its link has to
 * be a page the research actually retrieved.
 */
export function verifyAlternativeUrls(
  report: ResearchReport,
  catalogue: Catalogue = dbCatalogue(),
): ResearchReport {
  const notes = [...report.alternatives.notes];
  let dropped = 0;

  const alternatives = report.alternatives.alternatives.filter((alternative) => {
    if (resolveKnownUrl(alternative.url, catalogue)) return true;
    dropped += 1;
    return false;
  });

  if (dropped > 0) {
    notes.push(
      `${dropped} alternative${dropped === 1 ? "" : "s"} ${
        dropped === 1 ? "was" : "were"
      } removed because no source page was recorded for ${dropped === 1 ? "it" : "them"}.`,
    );
  }

  return { ...report, alternatives: { ...report.alternatives, alternatives, notes } };
}

/**
 * Every source id the report cites, in the order the sections cite them.
 *
 * The parameter is typed as a slice of the report schema so that a new
 * id-bearing field is a compile error here rather than a silently dropped
 * citation.
 */
export function collectSourceIds(
  report: Pick<
    ResearchReport,
    "identity" | "prices" | "reviews" | "reality" | "alternatives" | "decision"
  >,
): string[] {
  const ids: string[] = [];
  const push = (id: string | undefined | null) => {
    if (id && !ids.includes(id)) ids.push(id);
  };

  for (const id of report.identity.sourceIds) push(id);
  for (const id of report.prices.sourceIds) push(id);
  for (const offer of report.prices.offers) {
    for (const id of offer.sourceIds) push(id);
  }
  for (const id of report.reviews.sourceIds) push(id);
  for (const theme of report.reviews.themes) {
    for (const evidence of theme.evidence) push(evidence.sourceId);
  }
  for (const id of report.reality.sourceIds) push(id);
  for (const claim of report.reality.claims) {
    for (const evidence of claim.evidence) {
      for (const id of evidence.sourceIds) push(id);
    }
  }
  for (const id of report.alternatives.sourceIds) push(id);
  for (const alternative of report.alternatives.alternatives) {
    for (const id of alternative.sourceIds) push(id);
  }
  for (const id of report.decision.sourceIds) push(id);

  return ids;
}
