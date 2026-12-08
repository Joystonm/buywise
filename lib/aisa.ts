/**
 * AIsa client.
 *
 * All external research in BuyWise goes through AIsa's documented data APIs
 * (https://aisa.one/docs). Calls are made server-side only; the API key never
 * reaches the browser.
 *
 * Every endpoint below was read from AIsa's published OpenAPI document
 * (https://aisa.one/openapi.yaml) — the paths, the HTTP methods, the required
 * parameters and the response envelopes. Do not guess parameters; check the
 * document first. It was downloaded and parsed again on 8 December 2026, and
 * docs/architecture.md §9 records what is sent against what it publishes.
 *
 * Every call is bounded three ways: a per-request price cap sent to AIsa, a
 * daily spend cap enforced here, and an idempotency key so a retry cannot
 * charge twice.
 *
 * The response shapes themselves live in ./parsers.ts, which holds pure
 * functions with no I/O. That split is what lets the parsing be checked
 * against recorded live responses without spending anything.
 */

import { env } from "./env.js";
import { requestRemainingMs } from "./budget.js";
import { assertRunWithinBudget, assertWithinBudget, recordCall, SpendLimitError } from "./spend.js";

import {
  parseEbayResponse,
  parseFullTextResponse,
  parseRedditCommentsResponse,
  parseRedditSearchResponse,
  parseReportedCost,
  parseReportedCredits,
  parseScrapeResponse,
  parseWebSearchResponse,
  parseYoutubeResponse,
  type EbayListing,
  type FullTextHit,
  type RawEbayResponse,
  type RawFullTextResponse,
  type RawRedditCommentsResponse,
  type RawRedditSearchResponse,
  type RawScrapeResponse,
  type RawWebSearchResponse,
  type RawYoutubeResponse,
  type RedditComment,
  type RedditPost,
  type RedditThread,
  type ScrapeResult,
  type WebSearchHit,
  type YouTubeVideo,
} from "./parsers.js";

// Re-exported so callers can keep importing the shapes from one place.
export {
  parseEbayResponse,
  parseFullTextResponse,
  parsePrice,
  parseRedditCommentsResponse,
  parseRedditSearchResponse,
  parseReportedCost,
  parseReportedCredits,
  parseScrapeResponse,
  parseWebSearchResponse,
  parseYoutubeResponse,
  sellerName,
  shippingFromText,
} from "./parsers.js";
export type {
  EbayListing,
  FullTextHit,
  RawEbayResponse,
  RawFullTextResponse,
  RawRedditCommentsResponse,
  RawRedditSearchResponse,
  RawScrapeResponse,
  RawWebSearchResponse,
  RawYoutubeResponse,
  RedditComment,
  RedditPost,
  RedditThread,
  ScrapeResult,
  WebSearchHit,
  YouTubeVideo,
} from "./parsers.js";

export class AIsaError extends Error {
  readonly status: number;
  readonly endpoint: string;
  readonly body?: string;

  constructor(message: string, status: number, endpoint: string, body?: string) {
    super(message);
    this.name = "AIsaError";
    this.status = status;
    this.endpoint = endpoint;
    this.body = body;
  }
}

/**
 * Thrown when AIsa calls are switched off.
 *
 * It is raised before any network request is made, so no credit is spent and
 * no upstream service is contacted.
 */
export class AIsaDisabledError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AIsaDisabledError";
  }
}

export type AIsaCallOptions = {
  /** Query string parameters (GET). */
  query?: Record<string, string | number | boolean | undefined>;
  /** JSON body (POST). */
  body?: unknown;
  /** Per-request spend cap in USD. Defaults to the env-configured cap. */
  maxPriceUsd?: string;
  /** Idempotency key so a retry cannot double-charge. */
  idempotencyKey?: string;
  /** Overall timeout in milliseconds. */
  timeoutMs?: number;
  /** Research run this call belongs to, for spend attribution. */
  runId?: string | null;
};

const DEFAULT_TIMEOUT_MS = 20_000;
const MAX_ATTEMPTS = 2;

/**
 * How long this request may take.
 *
 * A request is never allowed to outlive the run it belongs to: the ceiling is
 * the moment its result is needed, less a moment to write the result down.
 * That moment is the phase's *request* deadline, which sits after the lookup
 * window — so a lookup that has already been paid for is allowed to finish
 * even when the window has closed, and the agent still has time to answer.
 * A request that cannot be given a sensible amount of time is not sent at
 * all.
 */
function timeoutFor(runId: string | null | undefined, requested?: number): number {
  const cap = requested ?? env.aisaCallTimeoutMs;
  if (!runId) return cap;

  const left = requestRemainingMs(runId);
  if (!Number.isFinite(left)) return cap;
  if (left <= 0) return Math.min(cap, 1_000);

  // A request that runs out of time is not retried — a slow page will not be
  // any faster the second time — so the request may use nearly all of what
  // is left, not half of it.
  return Math.max(1_000, Math.min(cap, left - 2_000));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Perform one AIsa API call with retries and a spend cap.
 */
export async function aisaRequest<T>(
  path: string,
  options: AIsaCallOptions = {},
): Promise<T> {
  // Checked first, before the key is read and before anything is sent: with
  // research switched off, no upstream request is made and nothing is charged.
  if (!env.aisaEnabled) {
    throw new AIsaDisabledError(
      "AIsa research calls are switched off (AISA_ENABLED=false). Nothing was looked up and nothing was charged.",
    );
  }

  const method = options.body === undefined ? "GET" : "POST";
  const url = new URL(`${env.aisaBaseUrl}${path}`);
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }

  const maxPrice = options.maxPriceUsd ?? env.aisaMaxPricePerRequestUsd;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${env.aisaApiKey}`,
    Accept: "application/json",
    // Header names as published by AIsa's OpenAPI document.
    "X-AISA-Max-Price-USD": maxPrice,
  };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (options.idempotencyKey) headers["Idempotency-Key"] = options.idempotencyKey;

  let lastError: unknown;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    assertWithinBudget();
    assertRunWithinBudget(options.runId);

    const controller = new AbortController();
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutFor(options.runId, options.timeoutMs ?? DEFAULT_TIMEOUT_MS));

    try {
      const response = await fetch(url, {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: controller.signal,
      });

      const text = await response.text();

      if (!response.ok) {
        // 429 and 5xx are worth retrying; everything else is deterministic.
        const retryable = response.status === 429 || response.status >= 500;
        if (retryable && attempt < MAX_ATTEMPTS) {
          await sleep(600 * 2 ** (attempt - 1) + Math.floor(Math.random() * 250));
          continue;
        }
        throw new AIsaError(
          `AIsa ${method} ${path} failed with ${response.status}`,
          response.status,
          path,
          text.slice(0, 600),
        );
      }

      let parsed: unknown;
      try {
        parsed = text ? JSON.parse(text) : {};
      } catch {
        throw new AIsaError(
          `AIsa ${method} ${path} returned a non-JSON body`,
          response.status,
          path,
          text.slice(0, 400),
        );
      }

      recordCall(
        path,
        parseReportedCost(parsed) ?? 0,
        parseReportedCredits(parsed),
        options.runId ?? null,
      );

      return parsed as T;
    } catch (error) {
      lastError = error;
      // A budget limit is not a transient failure: retrying it would only
      // spend more time and more money.
      if (error instanceof SpendLimitError) throw error;
      if (error instanceof AIsaError && error.status < 500 && error.status !== 429) throw error;
      // A request that ran out of time is not going to be any faster the
      // second time, and the retry would eat the rest of the run's window.
      if (timedOut) break;
      if (attempt === MAX_ATTEMPTS) break;
      await sleep(600 * 2 ** (attempt - 1) + Math.floor(Math.random() * 250));
    } finally {
      clearTimeout(timeout);
    }
  }

  if (lastError instanceof Error) throw lastError;
  throw new AIsaError(`AIsa ${method} ${path} failed`, 0, path);
}

/* -------------------------------------------------------------------------- */
/* Endpoint helpers                                                            */
/* -------------------------------------------------------------------------- */
/*                                                                             */
/* Each block below records the contract published for that endpoint: the path, */
/* the method, the required parameters and the shape of the response.          */
/* -------------------------------------------------------------------------- */

/**
 * Firecrawl scrape — fetch a single page as markdown.
 *
 * POST /apis/v1/firecrawl/scrape
 *   body (required: url, proxy) — url, proxy, formats, onlyCleanContent
 *   response — { success, creditsUsed, data: { markdown, metadata: {
 *                  title, description, sourceURL, statusCode } } }
 *
 * `onlyCleanContent` is published with a single permitted value (false), so it
 * is left out entirely and AIsa applies its own default. The response only
 * ever carries `markdown` either way.
 */
export async function scrapePage(
  url: string,
  runId?: string | null,
): Promise<ScrapeResult> {
  const response = await aisaRequest<RawScrapeResponse>(
    "/apis/v1/firecrawl/scrape",
    {
      body: {
        url,
        proxy: "basic",
        formats: ["markdown"],
      },
      idempotencyKey: `scrape:${url}`,
      runId,
    },
  );

  return parseScrapeResponse(response, url);
}

/**
 * Firecrawl search — ranked web results with snippets.
 *
 * POST /apis/v1/firecrawl/search
 *   body (required: query) — query, limit, sources, enterprise
 *   response — { success, creditsUsed, data: { web: [{ title, url, description }] } }
 */
export async function webSearch(
  query: string,
  limit = 8,
  runId?: string | null,
): Promise<WebSearchHit[]> {
  const response = await aisaRequest<RawWebSearchResponse>(
    "/apis/v1/firecrawl/search",
    { body: { query, limit }, idempotencyKey: `fsearch:${query}:${limit}`, runId },
  );

  return parseWebSearchResponse(response);
}

/**
 * Reddit search — public posts matching a query.
 *
 * GET /apis/v1/reddit/search
 *   query — query, limit, sort, timeframe, filter, count, after
 *   response — { success, after, cursor, credits_remaining, posts: [...] }
 *
 * `sort` accepts relevance | new | top | comment_count; `timeframe` accepts
 * all | day | week | month | year; `filter` accepts posts | comments.
 *
 * A post carries title, author, selftext, subreddit, score, num_comments,
 * created_utc, created_at_iso, url and permalink.
 */
export async function redditSearch(
  query: string,
  options: { limit?: number; sort?: string; timeframe?: string } = {},
  runId?: string | null,
): Promise<RedditPost[]> {
  const response = await aisaRequest<RawRedditSearchResponse>(
    "/apis/v1/reddit/search",
    {
      query: {
        query,
        limit: options.limit ?? 15,
        sort: options.sort ?? "relevance",
        // "all" rather than a rolling window: an owner who bought the product
        // two years ago still describes the same hardware.
        timeframe: options.timeframe ?? "all",
        // Posts only — comment hits have no title to cite.
        filter: "posts",
      },
      idempotencyKey: `reddit:${query}:${options.limit ?? 15}`,
      runId,
    },
  );

  return parseRedditSearchResponse(response);
}

/**
 * Reddit comments — read the discussion on a specific post.
 *
 * GET /apis/v1/reddit/post/comments
 *   query — url (the post's reddit URL), cursor, trim, trimmed
 *   response — { post: {...}, comments: [...], more: { cursor, has_more } }
 *
 * The endpoint returns the post alongside the discussion, so the thread's own
 * title and opening text come from here rather than from the search that
 * found it. Each comment may carry a `replies.items` array; one level of
 * replies is flattened into the comment list because the reply usually holds
 * the detail (the follow-up question, the correction).
 */
export async function redditComments(
  postUrl: string,
  runId?: string | null,
): Promise<{ post: RedditThread | null; comments: RedditComment[] }> {
  const response = await aisaRequest<RawRedditCommentsResponse>(
    "/apis/v1/reddit/post/comments",
    { query: { url: postUrl }, idempotencyKey: `redditc:${postUrl}`, runId },
  );

  return parseRedditCommentsResponse(response, postUrl);
}

/**
 * YouTube search — review and test videos.
 *
 * GET /apis/v1/youtube/search
 *   query — engine (required, "youtube"), q, gl, hl
 *   response — { videos: [{ id, title, link, description, views, channel,
 *                          published_time, length }] }
 */
export async function youtubeSearch(
  query: string,
  options: { gl?: string; hl?: string } = {},
  runId?: string | null,
): Promise<YouTubeVideo[]> {
  const response = await aisaRequest<RawYoutubeResponse>(
    "/apis/v1/youtube/search",
    {
      query: {
        engine: "youtube",
        q: query,
        gl: options.gl ?? "us",
        hl: options.hl ?? "en",
      },
      idempotencyKey: `yt:${query}`,
      runId,
    },
  );

  return parseYoutubeResponse(response);
}

/**
 * eBay search — live marketplace listings for a query.
 *
 * GET /apis/v1/ebay/search
 *   query — engine (required, "ebay_search"), q, country, condition, num,
 *            page, sort_by, price_min, price_max, ebay_domain, ...
 *   response — { organic_results: [{ title, link, price, original_price,
 *              shipping, condition, seller, rating, reviews, stock, ... }] }
 *
 * eBay sends prices as formatted strings and also pre-parsed `extracted_*`
 * numbers; the parsed number is preferred and the string is the fallback.
 */
export async function ebaySearch(
  query: string,
  options: { country?: string; condition?: string; limit?: number } = {},
  runId?: string | null,
): Promise<EbayListing[]> {
  const response = await aisaRequest<RawEbayResponse>(
    "/apis/v1/ebay/search",
    {
      query: {
        engine: "ebay_search",
        q: query,
        country: options.country ?? "US",
        // eBay errors instead of returning results when nothing matches
        // exactly. These are close-enough hits, and the caller scores them
        // for match confidence anyway, so a failed call is the worse option.
        include_related_results: "true",
        sort_by: "price_low_to_high",
        ...(options.condition ? { condition: options.condition } : {}),
      },
      idempotencyKey: `ebay:${query}`,
      runId,
    },
  );

  return parseEbayResponse(response);
}

/**
 * AIsa full-text search — web results with the page content included.
 *
 * GET /apis/v1/search/full
 *   query — q (required), count, offset, mkt, setLang, ...
 *   response — { webPages: { value: [{ name, url, snippet, content,
 *                                      datePublished, siteName }] } }
 *
 * Note: the live endpoint answered `404 not_found` on every attempt during
 * testing (with and without `mkt`/`setLang`), so it is not used by any
 * agent. Long-form review text is read with the page-retrieval and
 * web-search primitives instead.
 */
export async function fullTextSearch(
  query: string,
  count = 10,
  runId?: string | null,
): Promise<FullTextHit[]> {
  const response = await aisaRequest<RawFullTextResponse>(
    "/apis/v1/search/full",
    { query: { q: query, count }, idempotencyKey: `full:${query}:${count}`, runId },
  );

  return parseFullTextResponse(response);
}
