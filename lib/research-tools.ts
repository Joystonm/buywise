/**
 * Research primitives shared by the six agents.
 *
 * Each function talks to AIsa, records every source it saw in the source
 * catalogue, and returns the sources with the catalogue id the agent should
 * cite. An agent can only cite an id that came from one of these functions,
 * which is what makes the final citation check possible.
 *
 * Every primitive goes through the run's budget first (see ./budget.ts):
 *
 *  - a lookup that the budget refuses is not sent at all — nothing is
 *    fetched, nothing is charged — and the agent is told plainly that its
 *    window is closed, so it writes up what it already has;
 *  - a page or a query that has already been paid for is served from the
 *    run's cache, so the same source is never bought twice.
 */

import {
  ebaySearch,
  fullTextSearch,
  redditComments,
  redditSearch,
  scrapePage,
  webSearch,
  youtubeSearch,
  type EbayListing,
  type FullTextHit,
  type RedditComment,
  type RedditPost,
  type YouTubeVideo,
} from "./aisa.js";
import { allowCall, cacheGet, cacheSet, turnLookupsLeft } from "./budget.js";
import { recordEvent } from "./db.js";
import { registerSource, type CatalogSource } from "./sources.js";
import type { SourceKind } from "./evidence.js";
import { validateProductUrl } from "./url-guard.js";
import type { ResearchContext } from "./run-context.js";

export type { ResearchContext };

/**
 * What a tool says when the budget is closed.
 *
 * It is a normal result, not an error: the agent reads it, stops looking,
 * and reports what it has.
 */
export type BudgetRefusal = {
  exhausted: true;
  reason: string;
  lookupsLeft: number;
};

export type SourceRef = {
  /** Catalogue id — the only citation form the orchestrator accepts. */
  ref: string;
  url: string;
  title: string;
  site: string;
  kind: SourceKind;
  retrievedAt: string;
  snippet?: string;
  price?: number | null;
  currency?: string | null;
  rating?: number | null;
  reviewCount?: number | null;
};

const KNOWN_SITES: Record<string, string> = {
  "amazon.com": "Amazon",
  "amazon.co.uk": "Amazon UK",
  "amazon.in": "Amazon",
  "flipkart.com": "Flipkart",
  "walmart.com": "Walmart",
  "ebay.com": "eBay",
  "bestbuy.com": "Best Buy",
  "target.com": "Target",
  "newegg.com": "Newegg",
  "bhphotovideo.com": "B&H Photo",
  "apple.com": "Apple",
  "samsung.com": "Samsung",
  "dell.com": "Dell",
  "hp.com": "HP",
  "lenovo.com": "Lenovo",
  "store.google.com": "Google Store",
  "bose.com": "Bose",
  "sony.com": "Sony",
  "nike.com": "Nike",
  "croma.com": "Croma",
  "reliancedigital.in": "Reliance Digital",
  "ajio.com": "AJIO",
  "myntra.com": "Myntra",
  "reddit.com": "Reddit",
  "youtube.com": "YouTube",
  "wikipedia.org": "Wikipedia",
  "theverge.com": "The Verge",
  "tomsguide.com": "Tom's Guide",
  "techradar.com": "TechRadar",
  "cnet.com": "CNET",
  "gsmarena.com": "GSMArena",
  "notebookcheck.net": "Notebookcheck",
  "trustedreviews.com": "Trusted Reviews",
  "pcmag.com": "PCMag",
  "macrumors.com": "MacRumors",
  "anandtech.com": "AnandTech",
  "warell.com": "Walmart",
  "ikea.com": "IKEA",
  "argos.co.uk": "Argos",
  "mediamarkt.de": "MediaMarkt",
  "fnac.com": "Fnac",
  "backmarket.com": "Back Market",
  "newegg.ca": "Newegg",
};

/** A readable name for the site a URL belongs to. */
export function siteNameOf(url: string): string {
  let host = "unknown";
  try {
    host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "unknown";
  }
  if (KNOWN_SITES[host]) return KNOWN_SITES[host];
  const label = host.split(".")[0] ?? host;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function toRef(source: CatalogSource): SourceRef {
  return {
    ref: source.id,
    url: source.url,
    title: source.title,
    site: source.site,
    kind: source.kind,
    retrievedAt: source.retrievedAt,
    ...(source.snippet ? { snippet: source.snippet } : {}),
    price: source.price ?? null,
    currency: source.currency ?? null,
    rating: source.rating ?? null,
    reviewCount: source.reviewCount ?? null,
  };
}

/**
 * Record what a research tool just did.
 *
 * These events are what the interface shows as live activity, so they name
 * the call that actually happened — the page that was read, the query that
 * was run — rather than a generic stage label. Progress is best-effort: a
 * failure to write an event must never fail the research it describes.
 */
function note(runId: string | null | undefined, label: string, detail?: string): void {
  if (!runId) return;
  try {
    recordEvent(runId, "tool", label, detail);
  } catch {
    // The research continues even if the progress note cannot be written.
  }
}

/**
 * Ask the budget for permission to make one paid lookup.
 *
 * Returns the refusal to hand back to the model when the window is closed.
 */
function permit(ctx: ResearchContext): { refused?: BudgetRefusal } {
  if (!ctx.runId) return {};

  const decision = allowCall(ctx.runId, ctx.turnId);
  if (decision.allowed) return {};

  note(ctx.runId, "Lookups used up", decision.reason);
  return {
    refused: {
      exhausted: true,
      reason: decision.reason,
      lookupsLeft: turnLookupsLeft(ctx.runId, ctx.turnId),
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Primitives                                                                  */
/* -------------------------------------------------------------------------- */

export type ScrapeOutcome = {
  url: string;
  title: string | null;
  /** Page content as markdown, truncated to keep the context small. */
  content: string;
  truncated: boolean;
  source: SourceRef;
};

const PAGE_CHAR_LIMIT = 9_000;

/** A Reddit thread, whether it was read through the API or scraped. */
function isRedditThread(url: string): boolean {
  return /(^|\.)reddit\.com$/i.test(safeHost(url)) && /\/comments\//i.test(url);
}

function safeHost(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Read one page and record it as a source.
 *
 * The URL is validated first: a page that resolves to internal
 * infrastructure is refused rather than forwarded to a scraper.
 *
 * A Reddit thread is read through Reddit's own API instead of being
 * scraped — the same discussion for one call, with the comments attached.
 */
export async function readPage(
  url: string,
  kind: SourceKind,
  ctx: ResearchContext,
): Promise<ScrapeOutcome | BudgetRefusal> {
  const validation = validateProductUrl(url);
  if (!validation.ok) throw new Error(validation.reason);

  const runId = ctx.runId;

  // A Reddit thread is not a page: it is a discussion, and Reddit's API
  // returns it with its comments attached.
  if (isRedditThread(validation.normalized)) {
    const thread = await readRedditThread(validation.normalized, ctx, null);
    if ("exhausted" in thread) return thread;

    const body = [
      thread.thread.title ?? "Reddit thread",
      "",
      thread.thread.body,
      "",
      ...thread.comments.map(
        (comment) => `${comment.author ?? "someone"}: ${comment.body}`,
      ),
    ].join("\n");

    return {
      url: validation.normalized,
      title: thread.thread.title,
      content: body.slice(0, PAGE_CHAR_LIMIT),
      truncated: body.length > PAGE_CHAR_LIMIT,
      source: thread.comments[0]?.source ?? {
        ref: "none",
        url: validation.normalized,
        title: thread.thread.title ?? "Reddit thread",
        site: "Reddit",
        kind: "forum",
        retrievedAt: new Date().toISOString(),
      },
    };
  }

  const cacheKey = `page:${validation.normalized}`;
  const cached = cacheGet<ScrapeOutcome>(runId, cacheKey);
  if (cached) {
    note(runId, "Read a page", `${validation.normalized} (already read)`);
    return cached;
  }

  const { refused } = permit(ctx);
  if (refused) return refused;

  note(runId, "Read a page", validation.normalized);

  const page = await scrapePage(validation.normalized, runId);
  const content = page.markdown.slice(0, PAGE_CHAR_LIMIT);

  const source = registerSource({
    url: page.url,
    title: page.title ?? undefined,
    site: siteNameOf(page.url),
    kind,
    snippet: content.slice(0, 400) || undefined,
    tool: "firecrawl.scrape",
  }, runId);

  const outcome: ScrapeOutcome = {
    url: page.url,
    title: page.title,
    content,
    truncated: page.markdown.length > PAGE_CHAR_LIMIT,
    source: toRef(source),
  };

  cacheSet(runId, cacheKey, outcome);
  return outcome;
}

/** Search the web and record every hit as a source. */
export async function searchWeb(
  query: string,
  limit = 8,
  kind: SourceKind = "review",
  ctx: ResearchContext,
): Promise<{ query: string; hits: SourceRef[] } | BudgetRefusal> {
  const runId = ctx.runId;

  const cacheKey = `search:${query}:${limit}`;
  const cached = cacheGet<{ query: string; hits: SourceRef[] }>(runId, cacheKey);
  if (cached) {
    note(runId, "Searched the web", `${query} (already searched)`);
    return cached;
  }

  const { refused } = permit(ctx);
  if (refused) return refused;

  note(runId, "Searched the web", query);

  const results = await webSearch(query, limit, runId);

  const hits = results
    .filter((hit) => Boolean(hit.url))
    .map((hit) => {
      const source = registerSource({
        url: hit.url,
        title: hit.title || undefined,
        site: siteNameOf(hit.url),
        kind,
        snippet: hit.snippet || undefined,
        tool: "firecrawl.search",
      }, runId);
      return toRef(source);
    });

  const outcome = { query, hits };
  cacheSet(runId, cacheKey, outcome);
  return outcome;
}

/** Find Reddit threads about a product. */
export async function findRedditPosts(
  query: string,
  limit = 12,
  ctx: ResearchContext,
): Promise<
  { query: string; posts: (RedditPost & { source: SourceRef })[] } | BudgetRefusal
> {
  const runId = ctx.runId;

  const cacheKey = `reddit:${query}:${limit}`;
  const cached = cacheGet<{
    query: string;
    posts: (RedditPost & { source: SourceRef })[];
  }>(runId, cacheKey);
  if (cached) {
    note(runId, "Searched Reddit", `${query} (already searched)`);
    return cached;
  }

  const { refused } = permit(ctx);
  if (refused) return refused;

  note(runId, "Searched Reddit", query);

  const posts = await redditSearch(query, { limit }, runId);

  const outcome = {
    query,
    posts: posts.map((post) => {
      const source = registerSource({
        url: post.url,
        title: post.title || undefined,
        site: "Reddit",
        kind: "forum",
        snippet: post.body.slice(0, 400) || undefined,
        tool: "reddit.search",
      }, runId);
      return { ...post, source: toRef(source) };
    }),
  };

  cacheSet(runId, cacheKey, outcome);
  return outcome;
}

/**
 * Read the discussion on one Reddit thread.
 *
 * The endpoint returns the post alongside the comments, so the thread's own
 * title and opening text are authoritative here. The title passed by the
 * caller is only a fallback for when the response omits the post.
 */
export async function readRedditThread(
  url: string,
  ctx: ResearchContext,
  title?: string | null,
): Promise<
  | {
      thread: { url: string; title: string | null; body: string };
      comments: (RedditComment & { source: SourceRef })[];
    }
  | BudgetRefusal
> {
  const runId = ctx.runId;

  const cacheKey = `redditc:${url}`;
  const cached = cacheGet<{
    thread: { url: string; title: string | null; body: string };
    comments: (RedditComment & { source: SourceRef })[];
  }>(runId, cacheKey);
  if (cached) {
    note(runId, "Read a Reddit thread", `${url} (already read)`);
    return cached;
  }

  const { refused } = permit(ctx);
  if (refused) return refused;

  note(runId, "Read a Reddit thread", url);

  const { post, comments } = await redditComments(url, runId);

  const threadTitle = post?.title?.trim() || title?.trim() || null;
  const threadBody = post?.body?.trim() ?? "";

  const commentsWithSources = comments.map((comment) => {
    const permalink = comment.permalink ?? url;
    return {
      ...comment,
      source: toRef(
        registerSource({
          url: permalink,
          title: threadTitle ?? "Reddit comment",
          site: "Reddit",
          kind: "forum" as const,
          snippet: comment.body.slice(0, 400),
          tool: "reddit.comments",
        }, runId),
      ),
    };
  });

  const outcome = {
    thread: { url, title: threadTitle, body: threadBody },
    comments: commentsWithSources,
  };

  cacheSet(runId, cacheKey, outcome);
  return outcome;
}

/** Find YouTube reviews and tests. */
export async function findVideos(
  query: string,
  ctx: ResearchContext,
): Promise<
  { query: string; videos: (YouTubeVideo & { source: SourceRef })[] } | BudgetRefusal
> {
  const runId = ctx.runId;

  const cacheKey = `yt:${query}`;
  const cached = cacheGet<{
    query: string;
    videos: (YouTubeVideo & { source: SourceRef })[];
  }>(runId, cacheKey);
  if (cached) {
    note(runId, "Searched YouTube", `${query} (already searched)`);
    return cached;
  }

  const { refused } = permit(ctx);
  if (refused) return refused;

  note(runId, "Searched YouTube", query);

  const videos = await youtubeSearch(query, {}, runId);

  const outcome = {
    query,
    videos: videos
      .filter((video) => Boolean(video.url))
      .map((video) => ({
        ...video,
        source: toRef(
          registerSource({
            url: video.url,
            title: video.title || undefined,
            site: video.channel ?? "YouTube",
            kind: "video",
            snippet: video.description.slice(0, 400) || undefined,
            tool: "youtube.search",
          }, runId),
        ),
      })),
  };

  cacheSet(runId, cacheKey, outcome);
  return outcome;
}

/** Find live eBay listings for a product. */
export async function findListings(
  query: string,
  ctx: ResearchContext,
): Promise<
  { query: string; listings: (EbayListing & { source: SourceRef })[] } | BudgetRefusal
> {
  const runId = ctx.runId;

  const cacheKey = `ebay:${query}`;
  const cached = cacheGet<{
    query: string;
    listings: (EbayListing & { source: SourceRef })[];
  }>(runId, cacheKey);
  if (cached) {
    note(runId, "Searched eBay", `${query} (already searched)`);
    return cached;
  }

  const { refused } = permit(ctx);
  if (refused) return refused;

  note(runId, "Searched eBay", query);

  const listings = await ebaySearch(query, {}, runId);

  const outcome = {
    query,
    listings: listings
      .filter((listing) => Boolean(listing.url))
      .map((listing) => ({
        ...listing,
        source: toRef(
          registerSource({
            url: listing.url,
            title: listing.title || undefined,
            site: "eBay",
            kind: "marketplace",
            price: listing.price,
            currency: listing.currency,
            tool: "ebay.search",
          }, runId),
        ),
      })),
  };

  cacheSet(runId, cacheKey, outcome);
  return outcome;
}

/** Search with page content included — useful for long-form reviews. */
export async function searchWithContent(
  query: string,
  count = 8,
  kind: SourceKind = "review",
  ctx: ResearchContext,
): Promise<
  { query: string; hits: (FullTextHit & { source: SourceRef })[] } | BudgetRefusal
> {
  const runId = ctx.runId;

  const cacheKey = `full:${query}:${count}`;
  const cached = cacheGet<{
    query: string;
    hits: (FullTextHit & { source: SourceRef })[];
  }>(runId, cacheKey);
  if (cached) {
    note(runId, "Searched with page text", `${query} (already searched)`);
    return cached;
  }

  const { refused } = permit(ctx);
  if (refused) return refused;

  note(runId, "Searched with page text", query);

  const hits = await fullTextSearch(query, count, runId);

  const outcome = {
    query,
    hits: hits
      .filter((hit) => Boolean(hit.url))
      .map((hit) => ({
        ...hit,
        content: hit.content.slice(0, 6_000),
        source: toRef(
          registerSource({
            url: hit.url,
            title: hit.title || undefined,
            site: hit.siteName ?? siteNameOf(hit.url),
            kind,
            snippet: hit.snippet || undefined,
            tool: "search.full",
          }, runId),
        ),
      })),
  };

  cacheSet(runId, cacheKey, outcome);
  return outcome;
}
