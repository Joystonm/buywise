import { defineTool } from "eve/tools";
import { z } from "zod";

import { findListings } from "../../../../lib/research-tools";
import { researchContextFrom } from "../../../../lib/run-context";

/** Live marketplace listings, useful for second-hand and refurbished pricing. */
export default defineTool({
  description:
    "Look up live marketplace listings for a product, including condition and seller.",
  inputSchema: z.object({
    query: z
      .string()
      .describe(
        "A product query, e.g. 'MacBook Pro 14 M4 Pro 16GB 512GB'.",
      ),
  }),
  execute: async ({ query }, ctx) => {
    return await findListings(query, researchContextFrom(ctx));
  },
});
