/**
 * The research orchestrator.
 *
 * This is the only tool the root agent has. It runs the six research agents
 * in the order their work depends on, then assembles one report:
 *
 *   1. product-detective — what exactly is this product, and which variant?
 *   2. price-hunter, review-investigator, reality-checker, alternative-finder
 *      — these four do not depend on each other, so they run in parallel.
 *   3. decision-agent — reads the other five and gives the verdict.
 *
 * Two rules shape the code:
 *
 *   - Nothing is invented. If an agent fails, its section is empty and says
 *     why. The report is always a valid document, never a plausible guess.
 *   - Every citation is checked. Only ids that a research tool actually
 *     minted survive into the report, and any URL in the report's prose that
 *     no tool returned is removed.
 */

import { defineWorkflowTool, type WorkflowToolContext } from "eve/tools";
import { z } from "zod";

import {
  alternativesSchema,
  finalReportSchema,
  priceComparisonSchema,
  productIdentitySchema,
  realityCheckSchema,
  reviewAnalysisSchema,
  type Alternatives,
  type FinalReport,
  type PriceComparison,
  type ProductIdentity,
  type RealityCheck,
  type ResearchReport,
  type ReviewAnalysis,
} from "../../lib/schemas.js";
import { completeRun, failRun, getRun, recordEvent } from "../../lib/db.js";
import { spentByRun } from "../../lib/spend.js";
import {
  collectSourceIds,
  emptyAlternatives,
  emptyDecision,
  emptyPrices,
  emptyReality,
  emptyReviews,
  pruneSourceIds,
  stripUnverifiedUrls,
  verifyAlternativeUrls,
  verifyOfferUrls,
} from "../../lib/report.js";
import { catalogueDigest, resolveSources, validateSourceIds } from "../../lib/sources.js";
import { extractStructured } from "../../lib/structured.js";
import { detectRetailer } from "../../lib/url-guard.js";

export default defineWorkflowTool({
  description:
    "Research a product from a retail link and return an evidence-backed buying report: exact product and variant, prices across retailers, what owners report, whether the claims hold up, genuine alternatives, and a buy-or-not verdict with its sources.",
  inputSchema: z.object({
    productUrl: z
      .string()
      .describe("The product page URL to research, exactly as the user supplied it."),
  }),
  async *execute({ productUrl }, ctx) {
    "use workflow";
    const runId = ctx.session.id;

    try {
      const target = await loadTarget(runId, productUrl);
      const url = target.url;

      yield { stage: "identifying", message: "Identifying the exact product and variant" };
      await note(runId, "agent", "Product Detective started");

      const identityResult = await askAgent(
        ctx,
        "product-detective",
        productDetectiveMessage(url),
        productIdentitySchema,
      );
      const identity = identityResult.data ?? unknownIdentity(url, identityResult.error);
      await note(
        runId,
        "agent",
        "Product Detective finished",
        identityResult.error ?? identity.canonicalName,
      );

      yield {
        stage: "researching",
        message: "Comparing prices, reading reviews and checking the claims",
      };

      // These four do not depend on each other, so they run at the same time.
      await note(runId, "agent", "Price Hunter started");
      await note(runId, "agent", "Review Investigator started");
      await note(runId, "agent", "Reality Checker started");
      await note(runId, "agent", "Alternative Finder started");

      const [pricesResult, reviewsResult, realityResult, alternativesResult] = await Promise.all([
        askAgent(ctx, "price-hunter", priceHunterMessage(url, identity), priceComparisonSchema),
        askAgent(ctx, "review-investigator", reviewMessage(url, identity), reviewAnalysisSchema),
        askAgent(ctx, "reality-checker", realityMessage(url, identity), realityCheckSchema),
        askAgent(ctx, "alternative-finder", alternativesMessage(url, identity), alternativesSchema),
      ]);

      const prices: PriceComparison =
        pricesResult.data ?? emptyPrices(pricesResult.error ?? "Price research did not complete.");
      const reviews: ReviewAnalysis =
        reviewsResult.data ?? emptyReviews(reviewsResult.error ?? "Review research did not complete.");
      const reality: RealityCheck =
        realityResult.data ?? emptyReality(realityResult.error ?? "Claim checking did not complete.");
      const alternatives: Alternatives =
        alternativesResult.data ??
        emptyAlternatives(alternativesResult.error ?? "Alternative research did not complete.");

      await note(runId, "agent", "Price Hunter finished", `${prices.offers.length} offers`);
      await note(runId, "agent", "Review Investigator finished", `${reviews.themes.length} themes`);
      await note(runId, "agent", "Reality Checker finished", `${reality.claims.length} claims checked`);
      await note(
        runId,
        "agent",
        "Alternative Finder finished",
        `${alternatives.alternatives.length} alternatives`,
      );

      yield { stage: "deciding", message: "Turning the findings into a recommendation" };

      await note(runId, "agent", "Decision Agent started");

      const citedIds = collectSourceIds({
        identity,
        prices,
        reviews,
        reality,
        alternatives,
        // The recommendation has not been made yet, so it cannot cite
        // anything; the Decision Agent gets the catalogue separately.
        decision: emptyDecision("The recommendation has not been made yet."),
      });
      const evidence = await collectEvidence(citedIds);

      const decisionResult = await askAgent(
        ctx,
        "decision-agent",
        decisionMessage(url, identity, prices, reviews, reality, alternatives, evidence.digest),
        finalReportSchema,
      );
      const decision: FinalReport =
        decisionResult.data ??
        emptyDecision(decisionResult.error ?? "The recommendation could not be produced.");

      await note(runId, "agent", "Decision Agent finished", decision.verdict);

      const report: ResearchReport = {
        productUrl: url,
        canonicalUrl: url,
        retailer: target.retailer,
        identity,
        prices,
        reviews,
        reality,
        alternatives,
        decision,
        sources: [],
        completedAt: await nowIso(),
        costUsd: 0,
      };

      const outcome = await finalize(runId, report);

      return {
        runId,
        verdict: outcome.decision.verdict,
        headline: outcome.decision.headline,
        confidence: outcome.decision.confidence,
        sourceCount: outcome.sourceCount,
        gaps: outcome.decision.gaps,
        citationsDropped: outcome.dropped,
        unverifiedLinksRemoved: outcome.removed.length,
      };
    } catch (error) {
      // The run must never be left looking like it is still working.
      await markFailed(runId, describeError(error));
      throw error;
    }
  },
});

/* -------------------------------------------------------------------------- */
/* Agent calls                                                                 */
/* -------------------------------------------------------------------------- */

const JSON_ONLY = `

Return only a single JSON object that matches the requested schema. No prose, no
markdown fences, no explanation before or after the JSON.`;

/**
 * Ask one agent for a structured result.
 *
 * We request structured output, but we do not assume it arrived: if the turn
 * failed, or the answer does not match the schema, we ask once more in plain
 * JSON and parse that. If it still fails we return `null` and the caller
 * records the gap — we never fall back to an invented result.
 */
async function askAgent<T>(
  ctx: WorkflowToolContext,
  name: string,
  message: string,
  schema: z.ZodType<T>,
): Promise<{ data: T | null; error: string | null }> {
  const structured = await ctx.agent(name).send(message, {
    outputSchema: schema,
    signal: ctx.abortSignal,
  });
  const first = await structured.result();

  if (first.status === "completed") {
    const parsed = extractStructured(first.data, first.reply, schema);
    if (parsed) return { data: parsed, error: null };
  } else if (first.status === "cancelled") {
    return { data: null, error: "The agent's turn was cancelled." };
  }

  const plain = await ctx.agent(name).send(`${message}\n${JSON_ONLY}`, {
    signal: ctx.abortSignal,
  });
  const second = await plain.result();

  if (second.status === "cancelled") {
    return { data: null, error: "The agent's turn was cancelled." };
  }
  if (second.status === "failed") {
    return { data: null, error: second.error?.message ?? "The agent failed." };
  }

  const parsed = extractStructured(second.data, second.reply, schema);
  return parsed
    ? { data: parsed, error: null }
    : { data: null, error: "The agent did not return a result in the expected shape." };
}

/* -------------------------------------------------------------------------- */
/* Messages                                                                    */
/* -------------------------------------------------------------------------- */

function identityBlock(identity: ProductIdentity): string {
  const lines = [
    `Canonical name: ${identity.canonicalName}`,
    `Brand: ${identity.brand ?? "not established"}`,
    `Model: ${identity.model ?? "not established"}`,
    `Category: ${identity.category ?? "not established"}`,
  ];

  if (identity.variant) {
    lines.push(`Variant: ${identity.variant.label}`);
    lines.push(
      `Variant attributes: ${identity.variant.distinguishingAttributes.join(", ") || "none stated"}`,
    );
    lines.push(`Variant confirmed by the source page: ${identity.variant.confirmed ? "yes" : "no"}`);
  }

  if (identity.specs.length > 0) {
    lines.push("Specifications the product page stated:");
    for (const spec of identity.specs.slice(0, 30)) {
      lines.push(`- ${spec.label}: ${spec.value}`);
    }
  }

  if (identity.unresolved.length > 0) {
    lines.push("Still unresolved: " + identity.unresolved.join("; "));
  }

  return lines.join("\n");
}

function productDetectiveMessage(url: string): string {
  return `Identify the product behind this link.

Product URL: ${url}

Read the page, establish the exact product and variant, and report the
specifications the page actually states. Cite every page you used with the
source refs your tools returned.`;
}

function priceHunterMessage(url: string, identity: ProductIdentity): string {
  return `Find out what this exact product costs everywhere it is sold.

Product URL: ${url}

${identityBlock(identity)}

Search other retailers, read their product pages, and check marketplace
listings. Only count an offer when its variant attributes match the ones
above. Report the price you actually saw, whether it was verified or
estimated, and the availability the page states.

An offer's "url" must be exactly the URL your tool returned — never one you
reconstructed — and that offer's "sourceIds" must include the ref of the page
that URL came from. An offer whose page cannot be named is removed from the
report, so cite the ref of the listing itself, not of a similar page.`;
}

function reviewMessage(url: string, identity: ProductIdentity): string {
  return `Find out what owners actually report about this product.

Product URL: ${url}

${identityBlock(identity)}

Look at retailer reviews, owner forums and video reviews. Group what you find
into recurring themes, and keep isolated complaints separate from recurring
ones. Quote what owners said and cite every source with the refs your tools
returned.

Each quote's "sourceId" must be the ref of the page that quote was written on.
A theme whose quotes cannot be attributed is dropped from the report, and a
theme's "sourceCount" is recounted from the quotes that survive, so only
count the sources you can name.`;
}

function realityMessage(url: string, identity: ProductIdentity): string {
  return `Check the product's claims against independent evidence.

Product URL: ${url}

${identityBlock(identity)}

Take the claims the marketing makes — the claims in the product page's own
description, the headline specifications, and any performance claims — and
look for independent tests, reviews or documentation that bear on them.
Different test conditions are not a contradiction. State what each source
actually measured. Cite every source with the refs your tools returned.

Each piece of evidence must carry the refs of the pages it came from. An
evidence entry whose refs do not resolve is removed, so give the ref of the
source that actually measured the thing, and describe the conditions it
measured it under.`;
}

function alternativesMessage(url: string, identity: ProductIdentity): string {
  return `Find genuine alternatives to this product.

Product URL: ${url}

${identityBlock(identity)}

Look for other products that solve the same job for a similar buyer, and price
them. An alternative is only genuine if it competes with this product, not
merely something else in the same category.

An alternative's "url" must be exactly the URL your tool returned, and its
"sourceIds" must include the ref of that page — an alternative whose page
cannot be named is removed from the report. Do not write a product URL from
memory.`;
}

function decisionMessage(
  url: string,
  identity: ProductIdentity,
  prices: PriceComparison,
  reviews: ReviewAnalysis,
  reality: RealityCheck,
  alternatives: Alternatives,
  digest: string,
): string {
  const findings = {
    product: identity,
    prices,
    reviews,
    reality,
    alternatives,
  };

  return `Decide whether this product is worth buying right now.

Product URL: ${url}

Findings from the research agents:

${JSON.stringify(findings, null, 2)}

The sources those findings came from, with the ids you should cite:

${digest}

Give the verdict, the headline, the pros and cons, the risks, the price
story, what the buyer should do next, and what could not be established.
Cite the source ids above. Do not state a price, rating or statistic that is
not in the findings above — if you need something that is not there, list it
as a gap instead.`;
}

/* -------------------------------------------------------------------------- */
/* Fallbacks                                                                   */
/* -------------------------------------------------------------------------- */

function unknownIdentity(url: string, error: string | null): ProductIdentity {
  return {
    canonicalName: `The product at ${url}`,
    brand: null,
    model: null,
    category: null,
    summary: null,
    variant: null,
    specs: [],
    matchConfidence: 0,
    matchNotes:
      error ?? "The product page could not be read, so the exact product could not be established.",
    unresolved: ["The product identity could not be confirmed."],
    sourceIds: [],
  };
}

/* -------------------------------------------------------------------------- */
/* Steps — everything that touches the database or the clock lives here        */
/* -------------------------------------------------------------------------- */

async function loadTarget(runId: string, fallbackUrl: string) {
  "use step";
  const run = getRun(runId);
  const stored = run?.productUrl && run.productUrl.trim() !== "" ? run.productUrl : fallbackUrl;

  let retailer: string | null = null;
  try {
    retailer = detectRetailer(new URL(stored).hostname);
  } catch {
    retailer = null;
  }

  return { url: stored, retailer };
}

async function note(runId: string, type: string, label: string, detail?: string) {
  "use step";
  try {
    recordEvent(runId, type, label, detail);
  } catch {
    // Progress is best-effort: a failure to write an event must not fail a run.
  }
  return true;
}

async function nowIso() {
  "use step";
  return new Date().toISOString();
}

async function collectEvidence(ids: string[]) {
  "use step";
  const sources = resolveSources(ids);
  return { digest: catalogueDigest(sources) };
}

/**
 * The last gate before a report is stored.
 *
 * Citations that the catalogue does not know are removed, URLs that no tool
 * returned are taken out of the prose, offers whose page cannot be verified
 * lose their verified flag, and only then is the report written.
 */
async function finalize(runId: string, report: ResearchReport) {
  "use step";
  const ids = collectSourceIds(report);
  const { kept, dropped } = validateSourceIds(ids);

  const pruned = pruneSourceIds(report, new Set(kept));
  const { value: cleaned, removed } = stripUnverifiedUrls(pruned);
  const verified = verifyAlternativeUrls(verifyOfferUrls(cleaned));

  const sources = resolveSources(kept);
  const withSources: ResearchReport = { ...verified, sources };

  const run = getRun(runId);
  const startedAt = run?.startedAt ? Date.parse(run.startedAt) : Date.parse(withSources.completedAt);
  const durationMs = Math.max(0, Date.parse(withSources.completedAt) - startedAt);

  withSources.costUsd = spentByRun(runId);
  completeRun(runId, withSources, durationMs);

  return {
    decision: withSources.decision,
    sourceCount: sources.length,
    dropped,
    removed,
  };
}

async function markFailed(runId: string, message: string) {
  "use step";
  try {
    failRun(runId, message, spentByRun(runId));
  } catch {
    // Nothing more we can do here.
  }
  return true;
}

/** A short, safe description of an error. */
function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "The research run failed for an unknown reason.";
}
