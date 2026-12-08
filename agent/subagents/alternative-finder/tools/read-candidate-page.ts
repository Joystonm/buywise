import { defineTool } from "eve/tools";
import { z } from "zod";

import { readPage } from "../../../../lib/research-tools";
import { researchContextFrom } from "../../../../lib/run-context";

/** Read a candidate alternative's page to confirm it and get its price. */
export default defineTool({
  description:
    "Read a candidate alternative's product page to confirm what it is and what it costs.",
  inputSchema: z.object({
    url: z.string().describe("The candidate product page URL to read."),
  }),
  execute: async ({ url }, ctx) => {
    const page = await readPage(url, "retailer", researchContextFrom(ctx));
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
