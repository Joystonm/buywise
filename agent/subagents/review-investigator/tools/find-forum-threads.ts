import { defineTool } from "eve/tools";
import { z } from "zod";

import { findRedditPosts } from "../../../../lib/research-tools";
import { researchContextFrom } from "../../../../lib/run-context";

/** Forum threads, where owners often complain more freely than on a retailer. */
export default defineTool({
  description:
    "Search forum threads about a product, returning posts with their source references.",
  inputSchema: z.object({
    query: z
      .string()
      .describe("A forum-intent query, e.g. 'MacBook Pro 14 M4 Pro battery problem'."),
    limit: z
      .number()
      .int()
      .min(1)
      .max(30)
      .optional()
      .describe("How many threads to return (default 12)."),
  }),
  execute: async ({ query, limit }, ctx) => {
    return await findRedditPosts(query, limit ?? 12, researchContextFrom(ctx));
  },
});
