/**
 * Research primitives shared by the six agents.
 *
 * Each function talks to AIsa, records every source it saw in the source
 * catalogue, and returns the sources with the catalogue id the agent should
 * cite. An agent can only cite an id that came from one of these functions,
 * which is what makes the final citation check possible.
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
import { recordEvent } from "./db.js";
import { registerSource, type CatalogSource } from "./sources.js";
import type { SourceKind } from "./evidence.js";
import { validateProductUrl } from "./url-guard.js";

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

/**
 * Read one page and record it as a source.
 *
 * The URL is validated first: a page that resolves to internal
 * infrastructure is refused rather than forwarded to a scraper.
 */
export async function readPage(
  url: string,
  kind: SourceKind,
  runId?: string | null,
): Promise<ScrapeOutcome> {
  const validation = validateProductUrl(url);
  if (!validation.ok) throw new Error(validation.reason);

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

  return {
    url: page.url,
    title: page.title,
    content,
    truncated: page.markdown.length > PAGE_CHAR_LIMIT,
    source: toRef(source),
  };
}

/** Search the web and record every hit as a source. */
export async function searchWeb(
  query: string,
  limit = 8,
  kind: SourceKind = "review",
  runId?: string | null,
): Promise<{ query: string; hits: SourceRef[] }> {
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

  return { query, hits };
}

/** Find Reddit threads about a product. */
export async function findRedditPosts(
  query: string,
  limit = 12,
  runId?: string | null,
): Promise<{ query: string; posts: (RedditPost & { source: SourceRef })[] }> {
  note(runId, "Searched Reddit", query);

  const posts = await redditSearch(query, { limit }, runId);

  return {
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
}

/**
 * Read the discussion on one Reddit thread.
 *
 * The endpoint returns the post alongside its comments, so the thread's own
 * title and opening text are authoritative here. The title passed by the
 * caller is only a fallback for when the response omits the post.
 */
export async function readRedditThread(
  url: string,
  runId?: string | null,
  title?: string | null,
): Promise<{
  thread: { url: string; title: string | null; body: string };
  comments: (RedditComment & { source: SourceRef })[];
}> {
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

  return {
    thread: { url, title: threadTitle, body: threadBody },
    comments: commentsWithSources,
  };
}

/** Find YouTube reviews and tests. */
export async function findVideos(
  query: string,
  runId?: string | null,
): Promise<{ query: string; videos: (YouTubeVideo & { source: SourceRef })[] }> {
  note(runId, "Searched YouTube", query);

  const videos = await youtubeSearch(query, {}, runId);

  return {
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
}

/** Find live eBay listings for a product. */
export async function findListings(
  query: string,
  runId?: string | null,
): Promise<{ query: string; listings: (EbayListing & { source: SourceRef })[] }> {
  note(runId, "Searched eBay", query);

  const listings = await ebaySearch(query, {}, runId);

  return {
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
}

/** Search with page content included — useful for long-form reviews. */
export async function searchWithContent(
  query: string,
  count = 8,
  kind: SourceKind = "review",
  runId?: string | null,
): Promise<{ query: string; hits: (FullTextHit & { source: SourceRef })[] }> {
  note(runId, "Searched with page text", query);

  const hits = await fullTextSearch(query, count, runId);

  return {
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
}
