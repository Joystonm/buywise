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
  // MiniMax's default reasoning effort spends its whole token budget
  // thinking and never answers: measured on this prompt, the default took
  // 111 seconds and returned a truncated report, while a low effort took 23
  // seconds and returned the whole one. The run's clock decides this.
  reasoning: "low",
  tool: false,
});
