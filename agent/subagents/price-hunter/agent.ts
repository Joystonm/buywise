import { defineAgent } from "eve";

import { MINIMAX_CONTEXT_WINDOW_TOKENS, minimaxFast } from "../../../lib/model";

/**
 * Price Hunter.
 *
 * Finds the product at other retailers and compares what they charge. It runs
 * in parallel with the review and claim agents, and it is the one place
 * where a similar-but-different product must never be counted as the same
 * offer.
 */
export default defineAgent({
  description:
    "Finds the same product at other retailers and compares prices, availability and match confidence.",
  model: minimaxFast,
  modelContextWindowTokens: MINIMAX_CONTEXT_WINDOW_TOKENS,
  // A low reasoning effort keeps the turn short enough for the run's window.
  reasoning: "low",
  tool: false,
});
