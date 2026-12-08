import { defineAgent } from "eve";

import { MINIMAX_CONTEXT_WINDOW_TOKENS, minimaxReasoning } from "../lib/model";

/**
 * The BuyWise orchestrator.
 *
 * It has one job: turn a product link into a completed research report by
 * calling the `research-product` workflow tool, which runs the six research
 * agents. Everything else — identity, prices, reviews, claim checks,
 * alternatives, and the final recommendation — happens inside that tool.
 */
export default defineAgent({
  description:
    "Researches a product from a retail link and produces an evidence-backed buying report.",
  model: minimaxReasoning,
  modelContextWindowTokens: MINIMAX_CONTEXT_WINDOW_TOKENS,
  // The root agent's only job is to hand the link to the research workflow,
  // so it does not need to think hard about it — and the run's clock starts
  // with this turn.
  reasoning: "low",
  // The root agent has no work of its own, so the built-in copy-agent tool is
  // hidden. The authored `research-product` workflow tool stays visible.
  tool: false,
});
