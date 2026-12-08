/**
 * Response parsers for AIsa's documented data APIs.
 *
 * Every function here is pure: it takes a raw API response and returns
 * BuyWise's own shape. Nothing in this file performs I/O, reads the
 * environment or depends on the network, which is what makes the parsing
 * checkable against recorded live responses without spending anything.
 *
 * The raw shapes mirror what AIsa's published OpenAPI document says the
 * endpoints return. Where a response field is missing or differently shaped
 * than expected, the parser degrades to `null` or an empty string rather than
 * inventing a value.
 */

/* -------------------------------------------------------------------------- */
/* Spend                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * Pull the reported cost out of an AIsa response.
 *
 * The exact field name differs between endpoints, so several shapes are
 * accepted. When no cost is reported the answer is `null` — an unknown cost
 * is never invented, and never reported as zero when it was not zero.
 */
export function parseReportedCost(payload: unknown): number | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as Record<string, unknown>;

  const read = (source: Record<string, unknown>): number | null => {
    for (const key of ["costDollars", "cost_usd", "cost", "total_cost", "totalCost"]) {
      const value = source[key];
      if (typeof value === "number" && Number.isFinite(value)) return value;
    }
    return null;
  };

  const direct = read(record);
  if (direct !== null) return direct;

  const data = record.data;
  if (data && typeof data === "object") return read(data as Record<string, unknown>);

  return null;
}

/**
 * Pull the reported credit count out of an AIsa response.
 *
 * AIsa publishes what a call cost as credits, and the field name differs by
 * endpoint: the Firecrawl endpoints report `creditsUsed`, the Reddit
 * endpoints report `credits_charged`. A run's credit use is what the reader
 * actually pays for, so it is recorded rather than left at zero.
 *
 * A response that reports no credits at all returns `0`, which is the honest
 * answer: nothing was reported, so nothing is claimed.
 */
export function parseReportedCredits(payload: unknown): number {
  if (!payload || typeof payload !== "object") return 0;
  const record = payload as Record<string, unknown>;

  const read = (source: Record<string, unknown>): number => {
    for (const key of ["creditsUsed", "credits_used", "credits_charged", "creditsUsedTotal"]) {
      const value = source[key];
      if (typeof value === "number" && Number.isFinite(value)) return value;
    }
    return 0;
  };

  const direct = read(record);
  if (direct > 0) return direct;

  const data = record.data;
  if (data && typeof data === "object") return read(data as Record<string, unknown>);

  return 0;
}

/* -------------------------------------------------------------------------- */
/* Page retrieval                                                              */
/* -------------------------------------------------------------------------- */

export type ScrapeResult = {
  url: string;
  title: string | null;
  markdown: string;
  statusCode: number | null;
};

/** The raw shape of a firecrawl scrape response. */
export type RawScrapeResponse = {
  success?: boolean;
  creditsUsed?: number;
  data?: {
    markdown?: string;
    metadata?: { title?: string; description?: string; sourceURL?: string; statusCode?: number };
  };
};

/**
 * Read a scrape response.
 *
 * `fallbackUrl` is the URL that was asked for. The response repeats it in
 * `data.metadata.sourceURL` after redirects, and that final URL is the one
 * worth citing, so it wins when present.
 */
export function parseScrapeResponse(
  response: RawScrapeResponse,
  fallbackUrl: string,
): ScrapeResult {
  return {
    url: response.data?.metadata?.sourceURL ?? fallbackUrl,
    title: response.data?.metadata?.title ?? null,
    markdown: response.data?.markdown ?? "",
    statusCode: response.data?.metadata?.statusCode ?? null,
  };
}

/* -------------------------------------------------------------------------- */
/* Web search                                                                  */
/* -------------------------------------------------------------------------- */

export type WebSearchHit = {
  title: string;
  url: string;
  snippet: string;
};

export type RawWebSearchResponse = {
  success?: boolean;
  data?: { web?: { title?: string; url?: string; description?: string }[] };
};

/**
 * Read a firecrawl search response.
 *
 * A hit without a URL cannot be cited, so it is dropped here rather than
 * becoming an empty source in the report.
 */
export function parseWebSearchResponse(response: RawWebSearchResponse): WebSearchHit[] {
  return (response.data?.web ?? [])
    .filter((hit) => Boolean(hit?.url))
    .map((hit) => ({
      title: hit.title ?? "",
      url: hit.url ?? "",
      snippet: hit.description ?? "",
    }));
}

/* -------------------------------------------------------------------------- */
/* Reddit                                                                      */
/* -------------------------------------------------------------------------- */

export type RedditPost = {
  id: string;
  title: string;
  body: string;
  url: string;
  subreddit: string | null;
  author: string | null;
  score: number | null;
  comments: number | null;
  createdAt: string | null;
};

export type RawRedditSearchResponse = {
  success?: boolean;
  after?: string | null;
  cursor?: string | null;
  posts?: {
    id?: string;
    title?: string;
    selftext?: string;
    body?: string;
    permalink?: string;
    url?: string;
    subreddit?: string;
    author?: string;
    score?: number;
    num_comments?: number;
    created_utc?: number;
    created_at_iso?: string;
  }[];
};

/** Read a reddit search response. */
export function parseRedditSearchResponse(
  response: RawRedditSearchResponse,
): RedditPost[] {
  return (response.posts ?? [])
    .map((post) => {
      const permalink = post.permalink ?? "";
      const external = post.url ?? "";

      // Reddit permalinks come back relative ("/r/x/comments/…"). The comments
      // endpoint needs an absolute reddit.com URL.
      const url = permalink
        ? permalink.startsWith("http")
          ? permalink
          : `https://www.reddit.com${permalink}`
        : external.startsWith("http")
          ? external
          : "";

      const createdAt =
        post.created_at_iso ??
        (post.created_utc ? new Date(Number(post.created_utc) * 1000).toISOString() : null);

      return {
        id: post.id ?? "",
        title: post.title ?? post.body?.slice(0, 120) ?? "",
        body: post.selftext ?? post.body ?? "",
        url,
        subreddit: post.subreddit ?? null,
        author: post.author ?? null,
        score: typeof post.score === "number" ? post.score : null,
        comments: typeof post.num_comments === "number" ? post.num_comments : null,
        createdAt,
      };
    })
    .filter((post) => Boolean(post.url) && Boolean(post.title || post.body));
}

export type RedditComment = {
  id: string;
  author: string | null;
  body: string;
  score: number | null;
  createdAt: string | null;
  permalink: string | null;
  /** 0 for a top-level comment, 1 for a reply to it. */
  depth: number;
};

export type RedditThread = {
  id: string;
  title: string;
  body: string;
  url: string;
  author: string | null;
  subreddit: string | null;
  score: number | null;
  commentCount: number | null;
  createdAt: string | null;
};

/** A comment exactly as AIsa returns it, including its nested replies. */
type RawRedditComment = {
  id?: string;
  parentId?: string;
  author?: string;
  body?: string;
  score?: number;
  created_utc?: number;
  created_at_iso?: string;
  permalink?: string;
  url?: string;
  replies?: { items?: RawRedditComment[] };
};

function absoluteRedditUrl(value: string | undefined): string | null {
  if (!value) return null;
  if (value.startsWith("http")) return value;
  return `https://www.reddit.com${value.startsWith("/") ? "" : "/"}${value}`;
}

function toComment(raw: RawRedditComment, depth: number): RedditComment | null {
  const body = raw.body ?? "";
  if (!body.trim()) return null;
  return {
    id: raw.id ?? "",
    author: raw.author ?? null,
    body,
    score: typeof raw.score === "number" ? raw.score : null,
    createdAt:
      raw.created_at_iso ??
      (raw.created_utc ? new Date(Number(raw.created_utc) * 1000).toISOString() : null),
    permalink: absoluteRedditUrl(raw.permalink ?? raw.url),
    depth,
  };
}

export type RawRedditCommentsResponse = {
  success?: boolean;
  cursor?: string | null;
  post?: {
    id?: string;
    title?: string;
    selftext?: string;
    body?: string;
    permalink?: string;
    url?: string;
    subreddit?: string;
    author?: string;
    score?: number;
    num_comments?: number;
    created_utc?: number;
    created_at_iso?: string;
  };
  comments?: RawRedditComment[];
};

/**
 * Read a reddit comments response.
 *
 * One level of nested replies is flattened into the comment list, because a
 * reply usually holds the detail that matters — the follow-up question, the
 * correction, the owner's second look.
 */
export function parseRedditCommentsResponse(
  response: RawRedditCommentsResponse,
  fallbackUrl: string,
): { post: RedditThread | null; comments: RedditComment[] } {
  const comments: RedditComment[] = [];
  for (const raw of response.comments ?? []) {
    const top = toComment(raw, 0);
    if (top) comments.push(top);
    for (const reply of raw.replies?.items ?? []) {
      const nested = toComment(reply, 1);
      if (nested) comments.push(nested);
    }
  }

  const rawPost = response.post;
  const post: RedditThread | null = rawPost
    ? {
        id: rawPost.id ?? "",
        title: rawPost.title ?? "",
        body: rawPost.selftext ?? rawPost.body ?? "",
        url: absoluteRedditUrl(rawPost.permalink ?? rawPost.url) ?? fallbackUrl,
        author: rawPost.author ?? null,
        subreddit: rawPost.subreddit ?? null,
        score: typeof rawPost.score === "number" ? rawPost.score : null,
        commentCount:
          typeof rawPost.num_comments === "number" ? rawPost.num_comments : null,
        createdAt:
          rawPost.created_at_iso ??
          (rawPost.created_utc
            ? new Date(Number(rawPost.created_utc) * 1000).toISOString()
            : null),
      }
    : null;

  return { post, comments };
}

/* -------------------------------------------------------------------------- */
/* YouTube                                                                     */
/* -------------------------------------------------------------------------- */

export type YouTubeVideo = {
  title: string;
  url: string;
  channel: string | null;
  description: string;
  views: number | null;
  publishedAt: string | null;
};

export type RawYoutubeResponse = {
  videos?: {
    id?: string;
    title?: string;
    link?: string;
    description?: string;
    views?: number;
    channel?: { title?: string; name?: string; id?: string } | string;
    published_time?: string;
    length?: string;
  }[];
};

/**
 * Turn YouTube's search response into videos.
 *
 * The channel arrives either as an object (`{ title }`) or as a plain string
 * depending on the endpoint version, so both are accepted.
 */
export function parseYoutubeResponse(response: RawYoutubeResponse): YouTubeVideo[] {
  return (response.videos ?? []).map((row) => ({
    title: row.title ?? "",
    url: row.link ?? "",
    channel:
      typeof row.channel === "string"
        ? row.channel
        : (row.channel?.title ?? row.channel?.name ?? null),
    description: row.description ?? "",
    views: typeof row.views === "number" ? row.views : null,
    // YouTube returns a relative age here ("3 days ago"), not a timestamp,
    // so it is passed through as-is and never rendered as a date.
    publishedAt: row.published_time ?? null,
  }));
}

/* -------------------------------------------------------------------------- */
/* eBay                                                                        */
/* -------------------------------------------------------------------------- */

export type EbayListing = {
  title: string;
  url: string;
  price: number | null;
  currency: string | null;
  condition: string | null;
  seller: string | null;
  shipping: number | null;
  originalPrice: number | null;
};

export type RawEbayResponse = {
  organic_results?: {
    title?: string;
    link?: string;
    price?: string | number;
    original_price?: string | number;
    currency?: string;
    condition?: string;
    seller?: { name?: string; title?: string; username?: string } | string;
    shipping?: string | number;
    extracted_price?: number;
    extracted_original_price?: number;
    extracted_shipping?: number;
  }[];
};

/**
 * Turn eBay's search response into listings.
 *
 * eBay sends prices both as formatted strings and as pre-parsed
 * `extracted_*` numbers. The parsed number is preferred; the string is only
 * consulted when the endpoint did not supply one.
 */
export function parseEbayResponse(response: RawEbayResponse): EbayListing[] {
  return (response.organic_results ?? []).map((row) => ({
    title: row.title ?? "",
    url: row.link ?? "",
    price: row.extracted_price ?? parsePrice(row.price),
    currency: row.currency ?? null,
    condition: row.condition ?? null,
    seller: sellerName(row.seller),
    shipping: row.extracted_shipping ?? shippingFromText(row.shipping),
    originalPrice: row.extracted_original_price ?? parsePrice(row.original_price),
  }));
}

/** eBay returns the seller as an object; older shapes returned a string. */
export function sellerName(seller: unknown): string | null {
  if (typeof seller === "string") return seller;
  if (!seller || typeof seller !== "object") return null;
  const record = seller as Record<string, unknown>;
  for (const key of ["name", "title", "username"]) {
    const value = record[key];
    if (typeof value === "string" && value.trim() !== "") return value;
  }
  return null;
}

/**
 * Shipping cost from eBay's human-readable shipping text.
 *
 * eBay sends phrases like "Free delivery in 2-4 days" or "+$8.95 delivery".
 * "Free" means zero. Beyond that, a figure is only read out of the phrase
 * when it carries a currency marker and is the only one in it — "$8.95
 * delivery" is unambiguous, "2-4 days" and "$5 delivery + $3 handling" are
 * not. A delivery window must never be mistaken for a price, because a wrong
 * shipping figure would make the price comparison wrong.
 */
export function shippingFromText(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (text === "") return null;
  if (/\bfree\b/i.test(text)) return 0;

  const amounts = new Set<string>();
  const marked =
    /[$€£¥₹]\s*(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?)|(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?)\s*(?:USD|EUR|GBP|INR|JPY|AUD|CAD)\b/gi;

  for (const match of text.matchAll(marked)) {
    amounts.add((match[1] ?? match[2] ?? "").replace(/,/g, ""));
  }

  if (amounts.size !== 1) return null;

  const [only] = [...amounts];
  const parsed = Number(only);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/* -------------------------------------------------------------------------- */
/* Full-text search                                                            */
/* -------------------------------------------------------------------------- */

export type FullTextHit = {
  title: string;
  url: string;
  snippet: string;
  content: string;
  datePublished: string | null;
  siteName: string | null;
};

export type RawFullTextResponse = {
  webPages?: {
    value?: {
      name?: string;
      url?: string;
      snippet?: string;
      content?: string;
      datePublished?: string;
      siteName?: string;
    }[];
  };
};

/** Read a full-text search response. */
export function parseFullTextResponse(response: RawFullTextResponse): FullTextHit[] {
  return (response.webPages?.value ?? []).map((hit) => ({
    title: hit.name ?? "",
    url: hit.url ?? "",
    snippet: hit.snippet ?? "",
    content: hit.content ?? "",
    datePublished: hit.datePublished ?? null,
    siteName: hit.siteName ?? null,
  }));
}

/* -------------------------------------------------------------------------- */
/* Prices                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Parse a price into a number.
 *
 * Only values that are unambiguously prices are accepted: a plain number, or
 * a number carrying a currency symbol or code. eBay's formatted strings can
 * also be phrases — "Free delivery in 2-4 days" — and those are rejected
 * rather than scraped for digits, because a mis-parsed price would quietly
 * corrupt the price comparison.
 */
export function parsePrice(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  if (typeof value !== "string") return null;

  const text = value.trim();
  if (text === "") return null;

  const bare = /^(\d{1,3}(?:[,\s]\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)$/.exec(text);
  if (bare) {
    const parsed = Number(text.replace(/[,\s]/g, ""));
    return Number.isFinite(parsed) ? parsed : null;
  }

  const marked =
    /^(?:USD|EUR|GBP|INR|JPY|AUD|CAD)?\s*[$€£¥₹]?\s*(\d{1,3}(?:[,\s]\d{3})*(?:\.\d{1,2})?)\s*(?:USD|EUR|GBP|INR|JPY|AUD|CAD)?$/i.exec(
      text,
    );
  if (!marked) return null;

  const parsed = Number(marked[1].replace(/[,\s]/g, ""));
  return Number.isFinite(parsed) ? parsed : null;
}
