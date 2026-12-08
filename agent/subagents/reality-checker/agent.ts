import { defineAgent } from "eve";

import { MINIMAX_CONTEXT_WINDOW_TOKENS, minimaxReasoning } from "../../../lib/model";

/**
 * Reality Checker.
 *
 * Tests the product's claims against what independent sources actually
 * measured. It runs on the reasoning model because the interesting work is
 * judging whether two measurements are comparable at all.
 */
export default defineAgent({
  description:
    "Checks marketing claims against independent measurements, without treating different test conditions as contradictions.",
  model: minimaxReasoning,
  modelContextWindowTokens: MINIMAX_CONTEXT_WINDOW_TOKENS,
  // See the Decision Agent: a low reasoning effort is what keeps the turn
  // short enough for the run's window.
  reasoning: "low",
  tool: false,
});
