import { defineAgent } from "eve";

import { MINIMAX_CONTEXT_WINDOW_TOKENS, minimaxFast } from "../../../lib/model";

/**
 * Product Detective.
 *
 * Establishes exactly which product the user linked to: brand, model, the
 * variant (capacity, colour, size — the things that make two listings
 * different products), and the specifications the page states. Everything
 * downstream depends on this being right, so it runs first and on its own.
 */
export default defineAgent({
  description:
    "Identifies the exact product, variant and specifications behind a retail link.",
  model: minimaxFast,
  modelContextWindowTokens: MINIMAX_CONTEXT_WINDOW_TOKENS,
  // A low reasoning effort keeps the turn short enough for the run's window.
  reasoning: "low",
  tool: false,
});
