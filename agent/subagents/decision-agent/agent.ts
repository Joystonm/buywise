import { defineAgent } from "eve";

import { MINIMAX_CONTEXT_WINDOW_TOKENS, minimaxReasoning } from "../../../lib/model";

/**
 * Decision Agent.
 *
 * Reads the other five agents' findings and produces the buying verdict. It
 * has no research tools on purpose: it must reason over the evidence that was
 * gathered, not go and gather more.
 */
export default defineAgent({
  description:
    "Turns research findings into a clear buy-or-not buying recommendation with stated confidence.",
  model: minimaxReasoning,
  modelContextWindowTokens: MINIMAX_CONTEXT_WINDOW_TOKENS,
  tool: false,
});
