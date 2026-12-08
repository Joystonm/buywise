import { defineTool } from "eve/tools";
import { z } from "zod";

import { findListings } from "../../../../lib/research-tools";
import { researchContextFrom } from "../../../../lib/run-context";

/** Marketplace pricing for the alternatives, so a price comparison is real. */
export default defineTool({
  description:
    "Look up live marketplace listings for an alternative product, including condition and price.",
  inputSchema: z.object({
    query: z.string().describe("A product query, e.g. 'Dell XPS 14 2025'."),
  }),
  execute: async ({ query }, ctx) => {
    return await findListings(query, researchContextFrom(ctx));
  },
});
