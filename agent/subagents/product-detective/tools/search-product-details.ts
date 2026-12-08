import { defineTool } from "eve/tools";
import { z } from "zod";

import { searchWeb } from "../../../../lib/research-tools";
import { researchContextFrom } from "../../../../lib/run-context";

/**
 * Search for manufacturer pages and spec sheets.
 *
 * These are the sources that confirm a model number or a specification that
 * the retailer page leaves out.
 */
export default defineTool({
  description:
    "Search the web for manufacturer pages or spec sheets about a product, and return the results with their source references.",
  inputSchema: z.object({
    query: z
      .string()
      .describe(
        "A specific query, e.g. 'Apple MacBook Pro 14 M4 Pro specs site:apple.com'.",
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
    const result = await searchWeb(query, limit ?? 8, "spec", researchContextFrom(ctx));
    return result;
  },
});
