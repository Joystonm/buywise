import { defineAgent } from "eve";

import { MINIMAX_CONTEXT_WINDOW_TOKENS, minimaxFast } from "../../../lib/model";

/**
 * Review Investigator.
 *
 * Reads what owners actually say about the product and separates the themes
 * that recur across independent sources from the ones that appear once.
 */
export default defineAgent({
  description:
    "Investigates owner reviews and recurring complaints, separating repeated themes from one-off comments.",
  model: minimaxFast,
  modelContextWindowTokens: MINIMAX_CONTEXT_WINDOW_TOKENS,
  // A low reasoning effort keeps the turn short enough for the run's window.
  reasoning: "low",
  tool: false,
});
