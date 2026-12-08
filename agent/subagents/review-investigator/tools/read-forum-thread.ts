import { defineTool } from "eve/tools";
import { z } from "zod";

import { readRedditThread } from "../../../../lib/research-tools";
import { researchContextFrom } from "../../../../lib/run-context";

/** Read the replies in a forum thread — where the detail usually is. */
export default defineTool({
  description:
    "Read the discussion inside a forum thread, returning the thread's own title and opening text together with its replies, each with a source reference.",
  inputSchema: z.object({
    url: z.string().describe("The forum thread URL to read."),
    title: z
      .string()
      .optional()
      .describe("The thread's title, if you already know it from a search result."),
  }),
  execute: async ({ url, title }, ctx) => {
    return await readRedditThread(url, researchContextFrom(ctx), title ?? null);
  },
});
