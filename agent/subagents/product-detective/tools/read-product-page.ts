import { defineTool } from "eve/tools";
import { z } from "zod";

import { readPage } from "../../../../lib/research-tools";
import { researchContextFrom } from "../../../../lib/run-context";

/**
 * Read the product page the user linked to.
 *
 * The page is fetched by AIsa's scraper, not by this process, and the URL is
 * checked first so an internal address is never forwarded upstream.
 */
export default defineTool({
  description:
    "Fetch the product page and return its title, content and the source reference to cite.",
  inputSchema: z.object({
    url: z.string().describe("The product page URL to read."),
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
