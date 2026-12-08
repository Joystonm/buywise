/**
 * Shared contracts.
 *
 * Each research agent returns one of these shapes. They are the single source
 * of truth for what the orchestrator persists and what the UI renders, so the
 * report can never show a field that no agent actually produced.
 *
 * Two rules hold everywhere:
 *  - `sourceIds` only ever contains IDs minted by the evidence ledger.
 *  - A field that could not be researched is `null`, never a guess.
 */

import { z } from "zod";

/** A citation: one or more ledger IDs backing a statement. */
export const citationSchema = z.object({
  sourceIds: z.array(z.string()),
});

/** 0–1 confidence. Agents must be honest about uncertainty here. */
export const confidenceSchema = z.number().min(0).max(1);

/** URL as a plain string — validated in code, not by the model provider. */
export const urlSchema = z.string();

/* -------------------------------------------------------------------------- */
/* 1. Product Detective — what exactly is this product?                      */
/* -------------------------------------------------------------------------- */

export const productSpecSchema = z.object({
  label: z.string(),
  value: z.string(),
  /** True when the value came from the product page rather than a third party. */
  fromProductPage: z.boolean().default(false),
});

export const productVariantSchema = z.object({
  /** Human label for the variant, e.g. "16GB / 512GB / Space Black". */
  label: z.string(),
  /** The attributes that distinguish this variant from its siblings. */
  distinguishingAttributes: z.array(z.string()),
  /** True when the variant was confirmed from the source page or a spec sheet. */
  confirmed: z.boolean().default(false),
});

export const productIdentitySchema = z.object({
  canonicalName: z.string(),
  brand: z.string().nullable(),
  model: z.string().nullable(),
  category: z.string().nullable(),
  /** Short description of what the product is, from the product page. */
  summary: z.string().nullable(),
  variant: productVariantSchema.nullable(),
  specs: z.array(productSpecSchema),
  /** 0–1. How sure we are this is the same product, not a sibling variant. */
  matchConfidence: confidenceSchema,
  /** Why the match is (or isn't) certain. */
  matchNotes: z.string(),
  /** Things that could not be determined. */
  unresolved: z.array(z.string()),
  sourceIds: z.array(z.string()),
});

export type ProductIdentity = z.infer<typeof productIdentitySchema>;

/* -------------------------------------------------------------------------- */
/* 2. Price Hunter — who sells it, for how much, and is it really the same?   */
/* -------------------------------------------------------------------------- */

export const priceOfferSchema = z.object({
  retailer: z.string(),
  url: urlSchema,
  price: z.number().nullable(),
  currency: z.string().nullable(),
  condition: z.string().nullable(),
  shipping: z.number().nullable(),
  /** "in_stock" | "out_of_stock" | "unknown" — never guessed. */
  availability: z.enum(["in_stock", "out_of_stock", "unknown"]),
  /** True when the price was read from the retailer page itself. */
  verified: z.boolean(),
  /** 0–1 confidence that this listing is the same product/variant. */
  matchConfidence: confidenceSchema,
  /** ISO timestamp of when the price was observed. */
  lastChecked: z.string(),
  sourceIds: z.array(z.string()),
});

export const priceComparisonSchema = z.object({
  offers: z.array(priceOfferSchema),
  lowestPrice: z.number().nullable(),
  lowestOfferRetailer: z.string().nullable(),
  highestPrice: z.number().nullable(),
  /** How many offers matched the target variant well enough to compare. */
  comparableOfferCount: z.number(),
  /** A price range is only meaningful when offers are comparable. */
  priceRangeIsMeaningful: z.boolean(),
  notes: z.array(z.string()),
  /** Retailers we looked for but could not price. */
  missing: z.array(z.string()),
  sourceIds: z.array(z.string()),
});

export type PriceComparison = z.infer<typeof priceComparisonSchema>;

/* -------------------------------------------------------------------------- */
/* 3. Review Investigator — what do owners actually report?                    */
/* -------------------------------------------------------------------------- */

export const reviewEvidenceSchema = z.object({
  sourceId: z.string(),
  quote: z.string(),
  /** Retailer or platform rating for this source, when it published one. */
  rating: z.number().nullable(),
});

export const reviewThemeSchema = z.object({
  theme: z.string(),
  /** "positive" | "negative" | "mixed" | "neutral". */
  sentiment: z.enum(["positive", "negative", "mixed", "neutral"]),
  /** How many separate sources raised this theme. */
  sourceCount: z.number(),
  /** How many times the theme was raised in total. */
  mentionCount: z.number(),
  /** True when the theme appears across multiple independent sources. */
  isRecurring: z.boolean(),
  /** True when only one source raised it. */
  isIsolated: z.boolean(),
  evidence: z.array(reviewEvidenceSchema),
  summary: z.string(),
});

export const reviewAnalysisSchema = z.object({
  themes: z.array(reviewThemeSchema),
  /** Aggregated owner rating across sources, when they publish one. */
  averageRating: z.number().nullable(),
  /** Number of ratings the average is based on. */
  ratingCount: z.number().nullable(),
  /** Sources consulted for this analysis. */
  sourceCount: z.number(),
  /** What the reviews do NOT cover — the gaps that limit confidence. */
  coverageGaps: z.array(z.string()),
  notes: z.array(z.string()),
  sourceIds: z.array(z.string()),
});

export type ReviewAnalysis = z.infer<typeof reviewAnalysisSchema>;

/* -------------------------------------------------------------------------- */
/* 4. Reality Checker — do the marketing claims hold up?                       */
/* -------------------------------------------------------------------------- */

export const claimEvidenceSchema = z.object({
  statement: z.string(),
  sourceIds: z.array(z.string()),
  /** What the source actually measured, so conditions are never conflated. */
  conditions: z.string().nullable(),
});

export const claimVerdictSchema = z.enum([
  "verified",
  "partially_verified",
  "unverified",
  "contradicted",
  "context_dependent",
]);

export const claimCheckSchema = z.object({
  claim: z.string(),
  verdict: claimVerdictSchema,
  confidence: confidenceSchema,
  evidence: z.array(claimEvidenceSchema),
  /** Why the verdict reads the way it does. */
  reasoning: z.string(),
  /** The claim under conditions that differ from the test conditions. */
  caveat: z.string().nullable(),
});

export const realityCheckSchema = z.object({
  claims: z.array(claimCheckSchema),
  /** Claims that could be checked with the sources we found. */
  checkedCount: z.number(),
  /** Claims we could not check at all. */
  uncheckableClaims: z.array(z.string()),
  /** Conflicting findings, stated rather than averaged away. */
  conflicts: z.array(z.string()),
  sourceIds: z.array(z.string()),
});

export type RealityCheck = z.infer<typeof realityCheckSchema>;

/* -------------------------------------------------------------------------- */
/* 5. Alternative Finder — what else solves the same job?                      */
/* -------------------------------------------------------------------------- */

export const alternativeSchema = z.object({
  name: z.string(),
  url: urlSchema,
  price: z.number().nullable(),
  currency: z.string().nullable(),
  retailer: z.string().nullable(),
  /** Why this is a genuine alternative rather than a different product. */
  reason: z.string(),
  /** What you give up by choosing this instead. */
  tradeoff: z.string().nullable(),
  /** 0–1 confidence it truly solves the same job. */
  matchConfidence: confidenceSchema,
  sourceIds: z.array(z.string()),
});

export const alternativesSchema = z.object({
  alternatives: z.array(alternativeSchema),
  /** The category these alternatives were drawn from. */
  category: z.string().nullable(),
  notes: z.array(z.string()),
  sourceIds: z.array(z.string()),
});

export type Alternatives = z.infer<typeof alternativesSchema>;

/* -------------------------------------------------------------------------- */
/* 6. Decision Agent — the buying intelligence                                 */
/* -------------------------------------------------------------------------- */

export const buyingVerdictSchema = z.enum([
  "buy",
  "buy_with_caution",
  "wait",
  "skip",
  "insufficient_evidence",
]);

export const finalReportSchema = z.object({
  verdict: buyingVerdictSchema,
  /** One line, no hedging. */
  headline: z.string(),
  /** A short paragraph explaining the verdict. */
  summary: z.string(),
  confidence: confidenceSchema,
  pros: z.array(z.string()),
  cons: z.array(z.string()),
  /** Risks that could change the verdict. */
  keyRisks: z.array(z.string()),
  /** The price story, in one paragraph. */
  priceVerdict: z.string(),
  /** What the buyer should do next. */
  recommendation: z.string(),
  /** What we could not establish. */
  gaps: z.array(z.string()),
  sourceIds: z.array(z.string()),
});

export type FinalReport = z.infer<typeof finalReportSchema>;

/* -------------------------------------------------------------------------- */
/* Sources — the ledger, serialised into the report.                          */
/* -------------------------------------------------------------------------- */

export const sourceRecordSchema = z.object({
  id: z.string(),
  url: z.string(),
  title: z.string(),
  site: z.string(),
  kind: z.enum([
    "retailer",
    "review",
    "forum",
    "video",
    "news",
    "spec",
    "manual",
    "marketplace",
  ]),
  retrievedAt: z.string(),
  snippet: z.string().optional(),
  rating: z.number().nullable().optional(),
  reviewCount: z.number().nullable().optional(),
  price: z.number().nullable().optional(),
  currency: z.string().nullable().optional(),
  tool: z.string(),
});

export type SourceRecordSchema = z.infer<typeof sourceRecordSchema>;

/* -------------------------------------------------------------------------- */
/* The complete report — persisted and rendered as-is.                        */
/* -------------------------------------------------------------------------- */

export const researchReportSchema = z.object({
  productUrl: urlSchema,
  canonicalUrl: urlSchema,
  /** Retailer the product URL came from, when it could be detected. */
  retailer: z.string().nullable(),
  identity: productIdentitySchema,
  prices: priceComparisonSchema,
  reviews: reviewAnalysisSchema,
  reality: realityCheckSchema,
  alternatives: alternativesSchema,
  decision: finalReportSchema,
  /** Every source the run consulted, in ledger order. */
  sources: z.array(sourceRecordSchema),
  /** ISO timestamp of when the run finished. */
  completedAt: z.string(),
  /** Total USD spent on research for this run. */
  costUsd: z.number(),
  /** How many paid AIsa lookups the run made. */
  lookups: z.number(),
  /** Credits AIsa reported for those lookups. */
  credits: z.number(),
});

export type ResearchReport = z.infer<typeof researchReportSchema>;
