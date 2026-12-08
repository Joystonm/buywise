# Test fixtures

These files are **trimmed recordings of live AIsa API responses**, captured on
**8 December 2026** against the real `api.aisa.one` REST endpoints while
building BuyWise. They exist so the response parsers can be checked against
what AIsa actually returns — not against a guess of what it returns.

Each file holds a handful of records rather than the whole response, and long
text fields (page markdown, review bodies) are cut short. Only the fields the
parsers read are kept, plus enough surrounding structure that the shape of the
real response stays visible.

| File | AIsa endpoint | What it covers |
| --- | --- | --- |
| `firecrawl-search.json` | `POST /apis/v1/firecrawl/search` | `data.web[]` — ranked results with `title`, `url`, `description` |
| `firecrawl-scrape.json` | `POST /apis/v1/firecrawl/scrape` | `data.markdown` plus `data.metadata` (title, `sourceURL`, `statusCode`) |
| `reddit-search.json` | `GET /apis/v1/reddit/search` | top-level `posts[]`, relative `permalink`s, `created_utc` and `created_at_iso` |
| `reddit-comments.json` | `GET /apis/v1/reddit/post/comments` | the post alongside its comments, and `replies.items` nesting |
| `reddit-comments-missing.json` | `GET /apis/v1/reddit/post/comments` | the "post does not exist" response — a valid request that returns nothing |
| `ebay-search.json` | `GET /apis/v1/ebay/search` | `organic_results[]` with formatted price strings, `extracted_*` numbers, seller objects and shipping phrases |
| `youtube-search.json` | `GET /apis/v1/youtube/search` | `videos[]` with a channel object and a relative `published_time` |

The subject in every recording is the Sony WH-1000XM5 — a product with real
price variation, a real defect (the hinge) and real owner discussion, which
makes it a useful test subject.

## Two behaviours these fixtures pin down

**eBay shipping is a phrase, not a number.** eBay sends
`"shipping": "Free delivery in 2-4 days"` and `"shipping": "+$8.95 delivery"`.
The first is free (0); the second is $8.95. A parser that scraped the first
number out of either string would read `2` and `8`, producing a wrong price
comparison. `parsePrice` rejects the first string outright and
`shippingFromText` recognises "free" before falling back to the number.

**A post that does not exist is not an error.** `reddit-comments-missing.json`
is what AIsa returns for a permalink that does not resolve: `success: true`,
a placeholder post titled "Page not found", and an empty `comments` array.
BuyWise must show "no discussion found", not report a failure or invent
comments.
