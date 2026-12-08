import { defineTool } from "eve/tools";
import { z } from "zod";

import { readPage } from "../../../../lib/research-tools";
import { researchContextFrom } from "../../../../lib/run-context";

/** Read a retailer listing to get its price and availability. */
export default defineTool({
  description:
    "Read a retailer's product page to get the current price, condition and stock status.",
  inputSchema: z.object({
    url: z.string().describe("The retailer page URL to read."),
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
