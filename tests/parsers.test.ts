/**
 * Parser tests.
 *
 * These check BuyWise's response parsers against recordings of real AIsa
 * responses (see tests/fixtures/README.md). They need no API key, no network
 * and no running agent, which means they can run in CI and they fail only when
 * a parser changes behaviour — not when an upstream service is down.
 *
 * Run with: npm test
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  parseEbayResponse,
  parseRedditCommentsResponse,
  parseRedditSearchResponse,
  parseReportedCost,
  parseReportedCredits,
  parseScrapeResponse,
  parseWebSearchResponse,
  parseYoutubeResponse,
  parsePrice,
  shippingFromText,
  type RawEbayResponse,
  type RawRedditCommentsResponse,
  type RawRedditSearchResponse,
  type RawScrapeResponse,
  type RawWebSearchResponse,
  type RawYoutubeResponse,
} from "../lib/parsers.js";

/** The fixtures live at <repo>/tests/fixtures; the build lands in <repo>/.test-build/tests. */
const FIXTURES = join(__dirname, "..", "..", "tests", "fixtures");

function fixture<T>(name: string): T {
  return JSON.parse(readFileSync(join(FIXTURES, name), "utf8")) as T;
}

/* -------------------------------------------------------------------------- */
/* Prices                                                                      */
/* -------------------------------------------------------------------------- */

test("parsePrice accepts values that are unambiguously prices", () => {
  assert.equal(parsePrice(179.99), 179.99);
  assert.equal(parsePrice(0), 0);
  assert.equal(parsePrice("179.99"), 179.99);
  assert.equal(parsePrice("$179.99"), 179.99);
  assert.equal(parsePrice("USD 42.50"), 42.5);
  assert.equal(parsePrice("€45.00"), 45);
  assert.equal(parsePrice("1,299.99"), 1299.99);
  assert.equal(parsePrice("1299"), 1299);
});

test("parsePrice rejects a format it cannot read unambiguously", () => {
  // European notation puts the decimal separator last. Guessing which
  // convention a retailer used would quietly scale a price by a thousand.
  assert.equal(parsePrice("€1.234,56"), null);
  assert.equal(parsePrice("1.234,56"), null);
});

test("parsePrice rejects anything it would have to guess at", () => {
  // The phrase that started this: scraping "2" out of a delivery window
  // would produce a $2 shipping cost that never existed.
  assert.equal(parsePrice("Free delivery in 2-4 days"), null);
  assert.equal(parsePrice("+$8.95 delivery"), null);
  assert.equal(parsePrice(""), null);
  assert.equal(parsePrice("   "), null);
  assert.equal(parsePrice("about 200 dollars"), null);
  assert.equal(parsePrice("N/A"), null);
  assert.equal(parsePrice(null), null);
  assert.equal(parsePrice(undefined), null);
  assert.equal(parsePrice({}), null);
  assert.equal(parsePrice(-5), null);
  assert.equal(parsePrice(Number.NaN), null);
});

test("shippingFromText reads eBay's shipping phrases", () => {
  assert.equal(shippingFromText("Free delivery in 2-4 days"), 0);
  assert.equal(shippingFromText("Free shipping"), 0);
  assert.equal(shippingFromText("+$8.95 delivery"), 8.95);
  assert.equal(shippingFromText("$8.95 delivery"), 8.95);
  // A delivery window is not a price.
  assert.equal(shippingFromText("Delivery in 2-4 days"), null);
  // Two amounts are ambiguous — the total is unknown.
  assert.equal(shippingFromText("$5 delivery + $3 handling"), null);
  assert.equal(shippingFromText(""), null);
  assert.equal(shippingFromText(undefined), null);
});

/* -------------------------------------------------------------------------- */
/* Spend                                                                       */
/* -------------------------------------------------------------------------- */

test("the credits a live call cost are read from the response", () => {
  // Firecrawl reports `creditsUsed`, Reddit reports `credits_charged`.
  // These are recordings of real responses, so the field names are the ones
  // the upstream service actually sends.
  assert.equal(parseReportedCredits(fixture("firecrawl-scrape.json")), 1);
  assert.equal(parseReportedCredits(fixture("firecrawl-search.json")), 1);
  assert.equal(parseReportedCredits(fixture("reddit-search.json")), 1);
  assert.equal(parseReportedCredits(fixture("reddit-comments.json")), 1);
});

test("a response that reports no credits is recorded as none, not as a guess", () => {
  // The eBay and YouTube endpoints do not report what they cost. Saying
  // "zero" would be a claim we cannot support, and so would any number we
  // made up — so the count stays at nothing and the run's own totals say so.
  assert.equal(parseReportedCredits(fixture("ebay-search.json")), 0);
  assert.equal(parseReportedCredits(fixture("youtube-search.json")), 0);
  assert.equal(parseReportedCredits({}), 0);
  assert.equal(parseReportedCredits(null), 0);
});

test("a reported cost is read when there is one, and left unknown when there is not", () => {
  assert.equal(parseReportedCost({ costDollars: 0.25 }), 0.25);
  assert.equal(parseReportedCost({ data: { cost_usd: 0.5 } }), 0.5);
  assert.equal(parseReportedCost(fixture("firecrawl-scrape.json")), null);
  assert.equal(parseReportedCost(null), null);
});

/* -------------------------------------------------------------------------- */
/* Page retrieval                                                              */
/* -------------------------------------------------------------------------- */

test("parseScrapeResponse reads a live firecrawl scrape", () => {
  const response = fixture<RawScrapeResponse>("firecrawl-scrape.json");
  const result = parseScrapeResponse(response, "https://electronics.sony.com/x");

  assert.equal(
    result.url,
    "https://electronics.sony.com/audio/headphones/headband/p/wh1000xm5-b",
  );
  assert.equal(
    result.title,
    "Sony WH-1000XM5 Premium Wireless Noise Cancelling Headphones | Black | Sony Electronics",
  );
  assert.equal(result.statusCode, 200);
  assert.ok(result.markdown.includes("WH-1000XM5"));
});

test("parseScrapeResponse falls back to the requested URL", () => {
  const result = parseScrapeResponse({}, "https://example.com/page");
  assert.equal(result.url, "https://example.com/page");
  assert.equal(result.title, null);
  assert.equal(result.markdown, "");
  assert.equal(result.statusCode, null);
});

/* -------------------------------------------------------------------------- */
/* Web search                                                                  */
/* -------------------------------------------------------------------------- */

test("parseWebSearchResponse reads a live firecrawl search", () => {
  const response = fixture<RawWebSearchResponse>("firecrawl-search.json");
  const hits = parseWebSearchResponse(response);

  assert.equal(hits.length, 3);
  assert.ok(hits[0].url.startsWith("https://electronics.sony.com/"));
  assert.equal(
    hits[0].title,
    "Sony WH-1000XM5 Premium Wireless Noise Cancelling Headphones | Black",
  );
  assert.ok(hits[0].snippet.includes("$198.00"));
});

test("parseWebSearchResponse drops hits with no URL", () => {
  const hits = parseWebSearchResponse({
    data: { web: [{ title: "No link" }, { url: "https://example.com", title: "Real" }] },
  });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].url, "https://example.com");
});

/* -------------------------------------------------------------------------- */
/* Reddit                                                                      */
/* -------------------------------------------------------------------------- */

test("parseRedditSearchResponse reads a live reddit search", () => {
  const response = fixture<RawRedditSearchResponse>("reddit-search.json");
  const posts = parseRedditSearchResponse(response);

  assert.equal(posts.length, 4);

  const first = posts[0];
  assert.equal(first.title, "Yes, I know, but I couldn't pass on this XM5 deal");
  // Reddit returns relative permalinks; the comments endpoint needs an
  // absolute URL, so the parser builds one.
  assert.ok(first.url.startsWith("https://www.reddit.com/r/SonyHeadphones/comments/"));
  assert.equal(first.subreddit, "SonyHeadphones");
  assert.equal(first.score, 219);
  assert.equal(first.comments, 66);
  assert.equal(first.createdAt, "2026-11-12T02:20:55.000Z");
  assert.ok(first.body.includes("$199"));
});

test("parseRedditSearchResponse derives a timestamp when only created_utc is present", () => {
  const posts = parseRedditSearchResponse({
    posts: [
      {
        id: "abc",
        title: "A post",
        permalink: "/r/test/comments/abc/a_post/",
        created_utc: 1794450055,
      },
    ],
  });
  assert.equal(posts[0].createdAt, "2026-11-12T02:20:55.000Z");
});

test("parseRedditSearchResponse drops posts with no usable URL", () => {
  const posts = parseRedditSearchResponse({
    posts: [{ id: "abc", title: "Orphan", permalink: "", url: "" }],
  });
  assert.equal(posts.length, 0);
});

test("parseRedditCommentsResponse reads a live thread and flattens replies", () => {
  const response = fixture<RawRedditCommentsResponse>("reddit-comments.json");
  const { post, comments } = parseRedditCommentsResponse(
    response,
    "https://www.reddit.com/r/SonyHeadphones/comments/1y5yi13/",
  );

  assert.ok(post);
  assert.equal(post.title, "Sony WH-1000XM4C vs XM5 – I need help deciding quickly!");
  assert.equal(post.subreddit, "SonyHeadphones");
  assert.equal(post.commentCount, 39);
  assert.equal(post.createdAt, "2026-11-26T10:59:48.000Z");
  assert.ok(post.url.startsWith("https://www.reddit.com/"));

  // Three top-level comments plus three replies.
  assert.equal(comments.length, 6);

  const top = comments.filter((comment) => comment.depth === 0);
  const replies = comments.filter((comment) => comment.depth === 1);
  assert.equal(top.length, 3);
  assert.equal(replies.length, 3);

  assert.equal(top[0].author, "Sparkee100");
  assert.equal(top[0].score, 3);
  assert.ok(top[0].permalink?.startsWith("https://www.reddit.com/"));
  assert.equal(replies[0].author, "Mediocre_Put8686");
  assert.ok(replies[0].body.includes("return"));
});

test("parseRedditCommentsResponse reports an empty thread without inventing one", () => {
  const response = fixture<RawRedditCommentsResponse>("reddit-comments-missing.json");
  const { post, comments } = parseRedditCommentsResponse(
    response,
    "https://www.reddit.com/r/headphones/comments/1c0xq0p/",
  );

  assert.equal(comments.length, 0);
  assert.ok(post);
  assert.equal(post.title, "Page not found");
  assert.equal(post.commentCount, 0);
});

test("parseRedditCommentsResponse survives a response with no post at all", () => {
  const { post, comments } = parseRedditCommentsResponse({}, "https://www.reddit.com/x/");
  assert.equal(post, null);
  assert.deepEqual(comments, []);
});

/* -------------------------------------------------------------------------- */
/* eBay                                                                        */
/* -------------------------------------------------------------------------- */

test("parseEbayResponse reads a live eBay search", () => {
  const response = fixture<RawEbayResponse>("ebay-search.json");
  const listings = parseEbayResponse(response);

  assert.equal(listings.length, 4);

  const [first, , third] = listings;

  assert.equal(first.price, 179.99);
  assert.equal(first.title, "Sony WH1000XM5/B Wireless Noise Canceling Bluetooth Headphones Over-Ear Style");
  assert.equal(first.url, "https://www.ebay.com/itm/278359701353");
  assert.equal(first.condition, "Certified - Refurbished");
  assert.equal(first.seller, "secondipity");
  // "Free delivery in 2-4 days" is free shipping, not $2.
  assert.equal(first.shipping, 0);
  assert.equal(first.originalPrice, null);

  assert.equal(third.price, 138.56);
  assert.equal(third.originalPrice, 148.99);
  assert.equal(third.shipping, 8.95);
});

test("parseEbayResponse accepts a string seller and a plain numeric price", () => {
  const listings = parseEbayResponse({
    organic_results: [
      {
        title: "Listing",
        link: "https://www.ebay.com/itm/1",
        price: "€45.00",
        seller: "some_seller",
        shipping: "Free shipping",
      },
    ],
  });

  assert.equal(listings[0].price, 45);
  assert.equal(listings[0].seller, "some_seller");
  assert.equal(listings[0].shipping, 0);
});

/* -------------------------------------------------------------------------- */
/* YouTube                                                                     */
/* -------------------------------------------------------------------------- */

test("parseYoutubeResponse reads a live youtube search", () => {
  const response = fixture<RawYoutubeResponse>("youtube-search.json");
  const videos = parseYoutubeResponse(response);

  assert.equal(videos.length, 3);

  const first = videos[0];
  assert.equal(first.title, "Sony WH-1000XM5 Review: Two Steps Forward, One Step Back!");
  assert.equal(first.url, "https://www.youtube.com/watch?v=6CsJZxfZsL0");
  assert.equal(first.channel, "Marques Brownlee");
  assert.equal(first.views, 6614590);
  // A relative age, not a timestamp — it must never be rendered as a date.
  assert.equal(first.publishedAt, "4y ago");
});

test("parseYoutubeResponse accepts a channel given as a string", () => {
  const videos = parseYoutubeResponse({
    videos: [{ title: "V", link: "https://youtube.com/watch?v=1", channel: "A Channel" }],
  });
  assert.equal(videos[0].channel, "A Channel");
});
