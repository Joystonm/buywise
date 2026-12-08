import { defineTool } from "eve/tools";
import { z } from "zod";

import { readPage } from "../../../../lib/research-tools";
import { researchContextFrom } from "../../../../lib/run-context";

/** Read a review page to get what reviewers said. */
export default defineTool({
  description:
    "Read a review page and return its content so the reviews themselves can be quoted.",
  inputSchema: z.object({
    url: z.string().describe("The review page URL to read."),
  }),
  execute: async ({ url }, ctx) => {
    const page = await readPage(url, "review", researchContextFrom(ctx));
    if ("exhausted" in page) return page;
    return {
      url: page.url,
      title: page.title,
      content: page.content,
      truncated: page.truncated,
      source: page.source,
    };
  },
});
