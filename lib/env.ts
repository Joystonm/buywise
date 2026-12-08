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
