import { defineTool } from "eve/tools";
import { z } from "zod";

import { searchWeb } from "../../../../lib/research-tools";
import { researchContextFrom } from "../../../../lib/run-context";

/** Find independent tests and measurements. */
export default defineTool({
  description:
    "Search for independent tests or measurements of a product claim, returning the results with their source references.",
  inputSchema: z.object({
    query: z
      .string()
      .describe(
        "A measurement query, e.g. 'MacBook Pro 14 M4 Pro battery life test loop'.",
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
    return await searchWeb(query, limit ?? 8, "news", researchContextFrom(ctx));
  },
});
