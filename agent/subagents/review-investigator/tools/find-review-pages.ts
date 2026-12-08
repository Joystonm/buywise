import { defineTool } from "eve/tools";
import { z } from "zod";

import { searchWeb } from "../../../../lib/research-tools";
import { researchContextFrom } from "../../../../lib/run-context";

/** Find review pages across retailers and editorial sites. */
export default defineTool({
  description:
    "Search for review pages about a product, returning the results with their source references.",
  inputSchema: z.object({
    query: z
      .string()
      .describe("A review-intent query, e.g. 'MacBook Pro 14 M4 Pro review'."),
    limit: z
      .number()
      .int()
      .min(1)
      .max(15)
      .optional()
      .describe("How many results to return (default 8)."),
  }),
  execute: async ({ query, limit }, ctx) => {
    return await searchWeb(query, limit ?? 8, "review", researchContextFrom(ctx));
  },
});
