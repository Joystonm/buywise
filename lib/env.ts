/**
 * Environment configuration.
 *
 * Every secret in BuyWise is read from the process environment and never leaves
 * the server. `requireEnv` fails loudly at first use rather than letting a
 * research run silently degrade.
 */

import { loadProjectEnv } from "./load-env.js";
import { fromRoot } from "./paths.js";

// Both the Next.js server and the eve agent process read the repository-root
// `.env.local` through this call.
loadProjectEnv();

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value || value.trim() === "") {
    throw new Error(
      `Missing environment variable ${name}. Copy .env.example to .env.local and fill it in.`,
    );
  }
  return value.trim();
}

function optionalEnv(name: string, fallback: string): string {
  const value = process.env[name];
  return value && value.trim() !== "" ? value.trim() : fallback;
}

export const env = {
  /**
   * Whether AIsa may be called at all.
   *
   * When this is false the app refuses to start a research run and says why,
   * rather than starting one that would spend credit. Nothing is fetched and
   * nothing is charged.
   */
  get aisaEnabled(): boolean {
    return optionalEnv("AISA_ENABLED", "true").toLowerCase() !== "false";
  },
  /** AIsa data API key. Server-side only. */
  get aisaApiKey(): string {
    return requireEnv("AISA_API_KEY");
  },
  /** AIsa REST base URL. */
  get aisaBaseUrl(): string {
    return optionalEnv("AISA_BASE_URL", "https://api.aisa.one");
  },
  /** MiniMax API key. Server-side only. */
  get minimaxApiKey(): string {
    return requireEnv("MINIMAX_API_KEY");
  },
  /** MiniMax OpenAI-compatible base URL. */
  get minimaxBaseUrl(): string {
    return optionalEnv("MINIMAX_BASE_URL", "https://api.minimax.io/v1");
  },
  /** Reasoning model — used by the agents that adjudicate evidence. */
  get minimaxReasoningModel(): string {
    return optionalEnv("MINIMAX_REASONING_MODEL", "MiniMax-M4");
  },
  /** Fast model — used by the agents that extract and normalise. */
  get minimaxFastModel(): string {
    return optionalEnv("MINIMAX_FAST_MODEL", "MiniMax-M3.1-Flash");
  },
  /** SQLite file for research history. */
  get databasePath(): string {
    const configured = optionalEnv("DATABASE_PATH", "./data/buywise.db");
    return fromRoot(configured);
  },
  /** Max USD AIsa may spend on a single upstream request. */
  get aisaMaxPricePerRequestUsd(): string {
    return optionalEnv("AISA_MAX_PRICE_PER_REQUEST_USD", "0.25");
  },
  /**
   * How long one upstream request may take before it is abandoned.
   *
   * A slow page must not be able to eat a research run's whole window, so
   * this is bounded on purpose: a request that has not answered by then is
   * treated as a dead end and the research moves on. It is still long enough
   * for a full page retrieval, which is the slowest call the agents make —
   * and it is shortened further when the run itself is close to its deadline.
   */
  get aisaCallTimeoutMs(): number {
    return Number(optionalEnv("AISA_CALL_TIMEOUT_MS", "40000"));
  },
  /**
   * The wall-clock budget for one whole research run, in milliseconds.
   *
   * The interface promises a result within about three minutes, so the run
   * itself is given a little over two and a half. Every phase draws from the
   * same clock.
   */
  get researchRunBudgetMs(): number {
    return Number(optionalEnv("RESEARCH_RUN_BUDGET_MS", "165000"));
  },
  /**
   * The lookup window the product-identification phase gets, in
   * milliseconds.
   *
   * This is the first thing the run does and everything else depends on it:
   * reading the product page is the slowest lookup of the whole run, and
   * without it the other agents have nothing to research.
   */
  get researchIdentifyBudgetMs(): number {
    return Number(optionalEnv("RESEARCH_IDENTIFY_BUDGET_MS", "20000"));
  },
  /**
   * The lookup window the four parallel research agents get, in
   * milliseconds.
   *
   * They run at the same time, so this is the length of the phase, not four
   * times it.
   */
  get researchParallelBudgetMs(): number {
    return Number(optionalEnv("RESEARCH_PARALLEL_BUDGET_MS", "20000"));
  },
  /**
   * How long the Decision Agent may take to write its answer, in
   * milliseconds.
   *
   * The Decision Agent makes no paid lookups — it reads what the other
   * agents found — so this is pure model time. It was measured at 23 seconds
   * on the live API.
   */
  get researchDecideBudgetMs(): number {
    return Number(optionalEnv("RESEARCH_DECIDE_BUDGET_MS", "35000"));
  },
  /**
   * How long a research agent may take to write its answer, in
   * milliseconds.
   *
   * This is the time the model needs to turn what it found into its report.
   * It is deliberately generous: a section that is cut off half-written is a
   * section the reader never sees, so the answer is worth more than another
   * lookup.
   */
  get researchAnswerMs(): number {
    return Number(optionalEnv("RESEARCH_ANSWER_MS", "25000"));
  },
  /**
   * The share of the run kept back for the decision, in milliseconds.
   *
   * The research phase stops this far short of the end of the run, so a slow
   * research phase can never leave the report without a recommendation.
   */
  get researchDecideReserveMs(): number {
    return Number(optionalEnv("RESEARCH_DECIDE_RESERVE_MS", "40000"));
  },
  /** Paid AIsa lookups one whole run may make. */
  get researchMaxCallsPerRun(): number {
    return Number(optionalEnv("RESEARCH_MAX_CALLS_PER_RUN", "20"));
  },
  /** Paid AIsa lookups one agent may make. */
  get researchMaxCallsPerAgent(): number {
    return Number(optionalEnv("RESEARCH_MAX_CALLS_PER_AGENT", "5"));
  },
  /** Max USD AIsa may spend across one research run. */
  get aisaMaxPricePerRunUsd(): string {
    return optionalEnv("AISA_MAX_PRICE_PER_RUN_USD", "1.50");
  },
  /** Max USD AIsa may spend across one calendar day (UTC). */
  get aisaMaxDailyUsd(): string {
    return optionalEnv("AISA_MAX_DAILY_USD", "5.00");
  },
  /** Requests per minute allowed against our own API. */
  get rateLimitPerMinute(): number {
    return Number(optionalEnv("RATE_LIMIT_PER_MINUTE", "20"));
  },
  /** Maximum product URLs accepted in one submission. */
  get maxUrlLength(): number {
    return Number(optionalEnv("MAX_URL_LENGTH", "2000"));
  },
  isProduction(): boolean {
    return process.env.NODE_ENV === "production";
  },
};
