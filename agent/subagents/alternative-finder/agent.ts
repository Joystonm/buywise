import { defineAgent } from "eve";

import { MINIMAX_CONTEXT_WINDOW_TOKENS, minimaxFast } from "../../../lib/model";

/**
 * Alternative Finder.
 *
 * Looks for products that solve the same job. It runs in parallel with the
 * other research agents, because it only needs the product's identity, not
 * the other agents' findings.
 */
export default defineAgent({
  description:
    "Finds alternative products that solve the same job, with the trade-off each one involves.",
  model: minimaxFast,
  modelContextWindowTokens: MINIMAX_CONTEXT_WINDOW_TOKENS,
  // A low reasoning effort keeps the turn short enough for the run's window.
  reasoning: "low",
  tool: false,
});
