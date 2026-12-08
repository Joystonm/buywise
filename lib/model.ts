/**
 * MiniMax models for eve.
 *
 * MiniMax exposes an OpenAI-compatible API (https://api.minimax.io/v1), so
 * BuyWise talks to it through `@ai-sdk/openai-compatible`. The key is read
 * from the environment at call time — never baked into a build artefact.
 *
 * Two models are configured:
 *  - the reasoning model (MiniMax-M4) adjudicates evidence: Reality Checker
 *    and the Decision Agent. MiniMax documents M4 as its current model for
 *    agentic work; M3 is the previous generation and stays selectable through
 *    MINIMAX_REASONING_MODEL.
 *  - the fast model (MiniMax-M3.1-Flash) extracts and normalises: Product
 *    Detective, Price Hunter, Review Investigator, Alternative Finder.
 *
 * MiniMax documents a 1M-token context window for all three models.
 */

import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { defineModel } from "eve/models";

import { env } from "./env.js";

/** MiniMax's published context window for the M3/M4 families. */
export const MINIMAX_CONTEXT_WINDOW_TOKENS = 1_000_000;

function minimaxProvider(apiKey: string) {
  return createOpenAICompatible({
    name: "minimax",
    baseURL: env.minimaxBaseUrl,
    apiKey,
  });
}

/** MiniMax-M4 — reasoning-heavy adjudication. */
export const minimaxReasoning = defineModel({
  id: "minimax/MiniMax-M4",
  authKey: "minimax-reasoning",
  auth: {
    principalType: "app",
    getToken: async () => ({ token: env.minimaxApiKey }),
  },
  create: ({ token }) => minimaxProvider(token)(env.minimaxReasoningModel),
});

/** MiniMax-M3.1-Flash — cheap extraction and normalisation. */
export const minimaxFast = defineModel({
  id: "minimax/MiniMax-M3.1-Flash",
  authKey: "minimax-fast",
  auth: {
    principalType: "app",
    getToken: async () => ({ token: env.minimaxApiKey }),
  },
  create: ({ token }) => minimaxProvider(token)(env.minimaxFastModel),
});
