import { defineTool } from "eve/tools";
import { z } from "zod";

import { searchWeb } from "../../../../lib/research-tools";
import { researchContextFrom } from "../../../../lib/run-context";

/** Find competing products in the same category. */
export default defineTool({
  description:
    "Search for alternative products in the same category, returning the results with their source references.",
  inputSchema: z.object({
    query: z
      .string()
      .describe(
        "A category query, e.g. 'best 14 inch laptops for developers 2026'.",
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
