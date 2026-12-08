import { defineTool } from "eve/tools";
import { z } from "zod";

import { searchWeb } from "../../../../lib/research-tools";
import { researchContextFrom } from "../../../../lib/run-context";

/** Find other retailers selling the product. */
export default defineTool({
  description:
    "Search the web for other retailers selling a product. Returns result pages with their source references.",
  inputSchema: z.object({
    query: z
      .string()
      .describe(
        "A purchase-intent query, e.g. 'MacBook Pro 14 M4 Pro 16GB 512GB buy price'.",
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(15)
      .optional()
      .describe("How many results to return (default 8)."),
  }),
  execute: async ({ query, limit }, ctx) => {
    return await searchWeb(query, limit ?? 8, "retailer", researchContextFrom(ctx));
  },
});
