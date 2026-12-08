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
import { knownUrls, normalizeUrl } from "./sources.js";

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

/** Fields that hold structured URLs or identifiers rather than prose. */
const STRUCTURED_KEYS = new Set(["productUrl", "canonicalUrl", "url", "id", "tool"]);

const URL_PATTERN = /https?:\/\/[^\s<>()[\]"']+/gi;

/** URLs in the catalogue, in both raw and normalised form. */
function catalogueUrlSet(): Set<string> {
  const known = knownUrls();
  const expanded = new Set<string>();
  for (const url of known) {
    expanded.add(url);
    expanded.add(url.replace(/\/$/, ""));
  }
  return expanded;
}

/**
 * Replace any URL in the report's prose that the catalogue does not know.
 *
 * Agents may only cite URLs that a tool actually returned. A URL that appears
 * in prose but not in the catalogue was written from memory, so it is removed
 * rather than shown to the reader.
 */
export function stripUnverifiedUrls<T>(value: T): { value: T; removed: string[] } {
  const known = catalogueUrlSet();
  const removed: string[] = [];

  const walk = (node: unknown, key: string | null): unknown => {
    if (typeof node === "string") {
      if (key && STRUCTURED_KEYS.has(key)) return node;
      return node.replace(URL_PATTERN, (match) => {
        const trimmed = match.replace(/[.,;:]+$/, "");
        const suffix = match.slice(trimmed.length);
        if (known.has(trimmed) || known.has(normalizeUrl(trimmed))) return trimmed + suffix;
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

  const reviews = {
    ...report.reviews,
    sourceIds: keep(report.reviews.sourceIds),
    themes: report.reviews.themes.map((theme) => ({
      ...theme,
      evidence: theme.evidence.filter((evidence) => kept.has(evidence.sourceId)),
    })),
  };

  const reality = {
    ...report.reality,
    sourceIds: keep(report.reality.sourceIds),
    claims: report.reality.claims.map((claim) => ({
      ...claim,
      evidence: claim.evidence.map((evidence) => ({
        ...evidence,
        sourceIds: keep(evidence.sourceIds),
      })),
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
 * An offer is only "verified" if we can point at the page it came from.
 *
 * If the retailer's URL is not in the catalogue, the offer stays — it may
 * still be a real listing — but it loses its verified flag and the report
 * says why.
 */
export function verifyOfferUrls(report: ResearchReport): ResearchReport {
  const known = catalogueUrlSet();
  const notes = [...report.prices.notes];
  let demoted = 0;

  const offers = report.prices.offers.map((offer) => {
    const url = offer.url.trim();
    const known1 = known.has(url) || known.has(normalizeUrl(url));
    if (known1) return offer;
    demoted += 1;
    return { ...offer, verified: false };
  });

  if (demoted > 0) {
    notes.push(
      `${demoted} offer${demoted === 1 ? "" : "s"} could not be tied to a source page and ${
        demoted === 1 ? "is" : "are"
      } marked unverified.`,
    );
  }

  return { ...report, prices: { ...report.prices, offers, notes } };
}

/**
 * Every source id the report cites, in the order the sections cite them.
 */
export function collectSourceIds(report: {
  identity: { sourceIds: string[] };
  prices: { sourceIds: string[]; offers: { sourceIds: string[] }[] };
  reviews: {
    sourceIds: string[];
    themes: { evidence: { sourceId: string }[] }[];
  };
  reality: { sourceIds: string[]; claims: { evidence: { sourceIds: string[] }[] }[] };
  alternatives: { sourceIds: string[]; alternatives: { sourceIds: string[] }[] };
  decision: { sourceIds: string[] };
}): string[] {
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
