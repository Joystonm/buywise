import { defineTool } from "eve/tools";
import { z } from "zod";

import { readPage } from "../../../../lib/research-tools";
import { researchContextFrom } from "../../../../lib/run-context";

/** Read a source that makes or measures a claim. */
export default defineTool({
  description:
    "Read a page that states or measures a product claim — a spec sheet, a test report, a review.",
  inputSchema: z.object({
    url: z.string().describe("The page URL to read."),
  }),
  execute: async ({ url }, ctx) => {
    const page = await readPage(url, "spec", researchContextFrom(ctx));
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
