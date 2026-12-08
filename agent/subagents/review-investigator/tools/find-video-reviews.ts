import { defineTool } from "eve/tools";
import { z } from "zod";

import { findVideos } from "../../../../lib/research-tools";
import { researchContextFrom } from "../../../../lib/run-context";

/** Long-form video reviews, where problems usually get demonstrated. */
export default defineTool({
  description:
    "Search for video reviews and tests of a product, returning the videos with their source references.",
  inputSchema: z.object({
    query: z
      .string()
      .describe("A video-review query, e.g. 'MacBook Pro 14 M4 Pro long term review'."),
  }),
  execute: async ({ query }, ctx) => {
    return await findVideos(query, researchContextFrom(ctx));
  },
});
