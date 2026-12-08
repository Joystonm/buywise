# BuyWise — architecture

This document explains how BuyWise is put together and why. The
[README](../README.md) covers what it does and how to run it.

---

## 1. The shape of the problem

A user pastes a product URL. From that single fact, BuyWise has to work out:

1. **What the product is**, exactly — including which variant, because
   products are sold in variants that differ in ways that change the price
   completely.
2. **What it costs** everywhere it is sold, without confusing a near-miss for
   a match.
3. **What owners report** about it in their own words, separated into what one
   person said and what many people said.
4. **Whether the claims survive** independent testing.
5. **What the alternatives are**, and what they cost.
6. **What to do.**

Steps 2–5 all depend on step 1. Steps 2–5 do not depend on each other. That
single observation fixes the shape of the whole system.

---

## 2. Processes

BuyWise is two processes and one file.

```
process 1:  Next.js 16 (apps/web)
            serves the UI, proxies /eve/v1/* to process 2
                            │
process 2:  eve agent service
            hosts the six agents, calls AIsa and MiniMax
                            │
            process 3:  neither — node:sqlite is a library, not a server
                        both processes open the same file
```

`eve/next`'s `withEve()` starts the agent service alongside Next.js and
proxies the agent's routes, so the browser only ever sees one origin.

eve 1.10's CLI — the one `eve/next` runs to start the agent — declares
`engines.node: ">=24"` and refuses to start below it. `scripts/dev.mjs`
therefore starts the agent itself when no Node 24 is installed: it calls eve's
own CLI entry point (`dist/src/cli/run.js`, which is the same `runCli` the
bootstrap runs, minus the version check) and points the app at the agent with
`EVE_BASE_URL`, which is eve's documented way of using an agent you started
yourself. With a Node 24 installed, the launcher uses it instead and
`eve/next` starts the agent as usual. Either way the browser sees one origin
and one server to stop.

The SQLite file is the only shared state. `node:sqlite`'s `DatabaseSync` runs
in WAL mode, so the Next.js process can read a run's status while the agent
process is still writing it.

---

## 3. The seam between the web app and the agent

`agent/channels/research.ts` is the only route the browser talks to. It owns
everything the client must not be trusted with.

**Starting a run.** The handler:

1. rate-limits the caller (`lib/rate-limit.ts`);
2. reads and validates the body, then validates the URL (`lib/url-guard.ts`);
3. checks that fewer than three runs are in flight;
4. creates an eve session *without* running a turn;
5. writes the database row and the first event;
6. sends the message that starts the research;
7. returns `202` with the run id.

Step 4 is the important one. The session is created first and the row is
written second, so the run exists in the database before any agent can report
progress against it. There is no window in which an agent's first event refers
to a run that does not exist yet.

**The run id is the session id.** Nothing else is needed to correlate the two.

**Supervision.** `supervise()` waits on the delivery. If the turn ends without
a report — because the model answered in prose instead of calling the tool, or
because the tool threw — the run is marked `failed` with the reason. A run is
never left showing a spinner forever. A run that has been "running" for more
than thirty minutes is treated as abandoned and marked as such on the next
read.

---

## 4. The orchestrator

`agent/tools/research-product.ts` is a `defineWorkflowTool`, so it runs inside
eve's durable workflow runtime rather than as a plain tool call.

```
yield "identifying"  ──►  Product Detective
                          │
yield "researching"  ──►  ├─► Price Hunter        ─┐
                          ├─► Review Investigator  ─┤  Promise.all
                          ├─► Reality Checker      ─┤
                          └─► Alternative Finder   ─┘
                                     │
yield "deciding"      ──►  Decision Agent  ◄── findings + source digest
                                     │
                              the integrity pass
                                     │
                                 report
```

### Steps, and why they matter

eve's workflow runtime replays a workflow body deterministically. Anything
non-deterministic — the clock, randomness, `process.env`, the database — has to
live in a **step**. The orchestrator follows that rule strictly:

| In the workflow body | In a step |
| --- | --- |
| agent calls | `loadTarget` (reads the run row) |
| `yield` progress | `note` (writes an event) |
| assembling the report | `collectEvidence` (resolves source ids) |
| — | `finalize` (the integrity pass, then the write) |
| — | `nowIso`, `markFailed` |

This is not decoration: it is what makes a run resumable and what makes the
progress the interface shows a record of what actually happened, rather than a
guess.

### Asking an agent for structured output

`askAgent()` requests structured output with the agent's schema. It does not
assume it arrived:

1. If the turn completed and the output matches the schema — use it.
2. If the turn was cancelled — stop; that is not an error to retry.
3. Otherwise — ask once more, in plain JSON, and parse that.
4. If that also fails — return `null` and let the caller record the gap.

There is no third path. When an agent fails, its section is empty and says
why. It is never filled with a plausible-looking guess.

---

## 5. The agents

Each subagent is an eve agent with `tool: false` — the built-in copy-agent
tool is hidden — and a small set of authored tools under its own
`tools/` directory.

| Agent | Model | Tools |
| --- | --- | --- |
| Product Detective | fast | `read-product-page`, `search-product-details` |
| Price Hunter | fast | `search-prices`, `read-retailer-page`, `find-marketplace-listings` |
| Review Investigator | fast | `find-review-pages`, `read-review-page`, `find-forum-threads`, `read-forum-thread`, `find-video-reviews` |
| Reality Checker | reasoning | `search-claim-evidence`, `read-claim-source` |
| Alternative Finder | fast | `search-alternatives`, `read-candidate-page`, `find-marketplace-listings` |
| Decision Agent | reasoning | *(none — it reads the other agents' findings)* |

The Decision Agent has no tools on purpose. It reasons over a structured
digest of the other five agents' output and the sources behind it. Giving it
retrieval tools would let it go and find a different, conflicting story
instead of adjudicating the one it was given.

### Sharing instead of re-researching

`identityBlock()` renders the Product Detective's result — canonical name,
brand, model, category, variant label, distinguishing attributes, the specs
the page stated, and what is still unresolved — into the message for each
research agent.

So the four parallel agents know *which* product they are pricing, checking
and reviewing without each one going back to the product page to work it out.
That is both cheaper and more consistent: one agent's reading of the variant
is the one the whole report uses.

### The tools are the only writers

Every research tool follows the same shape:

```ts
export async function readPage(url, kind, runId) {
  const validation = validateProductUrl(url);
  if (!validation.ok) throw new Error(validation.reason);

  note(runId, "Read a page", validation.normalized);
  const page = await scrapePage(validation.normalized, runId);

  const source = registerSource({ url: page.url, title: page.title, ... }, runId);
  return { ...page, source: toRef(source) };
}
```

The tool registers the source and returns its catalogue id. The agent cites
that id. The agent never writes to the catalogue, and never invents an id.

---

## 6. The evidence system

This is the part that makes the no-fabrication promise mechanical rather than
aspirational.

### The catalogue

`lib/sources.ts` writes to the `catalog_sources` table. Each row carries the
URL, title, site, kind, retrieval timestamp, and whatever the tool returned —
price, currency, rating, review count, snippet — plus the name of the tool
that produced it.

`lib/evidence.ts` provides the ledger used for validation. It is
dependency-free and pure, which is what makes it directly testable:

- **ids are minted by the ledger**, in order, as `s1`, `s2`, …;
- **a URL is never catalogued twice** — the normalised URL (fragment dropped,
  tracking parameters stripped) is the key, so a page found by web search and
  then read by the scraper is one source, not two;
- **a repeated page is enriched, not duplicated** — a price found later fills
  in a record that had none;
- **`validate()` separates the ids that resolve from the ids that do not.**

### The integrity pass

`finalize()` in the orchestrator runs five checks before the report is
written:

```
collectSourceIds(report)
   └─► validateSourceIds(ids)      → kept, dropped
        └─► pruneSourceIds(report, kept)
             └─► stripUnverifiedUrls(report)   → value, removed[]
                  └─► verifyOfferUrls(report)
                       └─► verifyAlternativeUrls(report)
                            └─► completeRun(...)
```

1. **Collect** every id the report cites, in section order.
2. **Validate** them against the catalogue. Unknown ids are dropped and the
   count is recorded on the run — so a hallucinated citation is not merely
   invisible, it is counted.
3. **Prune** the dropped ids out of every section. A piece of evidence that
   cites nothing left is removed with it, and a theme whose every quote lost
   its citation goes too — with its source count recounted from the quotes
   that survived, so "recurring" means recurring among sources the report can
   name.
4. **Strip** any URL in the prose that the catalogue does not know, replacing
   it with a visible `[link removed: no matching source]` marker.
5. **Check every listing and alternative** against the catalogue:

   - a URL no tool returned means the price or the product behind it was
     written from memory — the listing is **removed**, and the report says how
     many were removed;
   - a page the catalogue knows but which the listing does not cite keeps its
     place but loses its `verified` flag;
   - the cheapest price is **recomputed** from the listings that survived, so
     the report never goes on calling a removed listing the cheapest.

The catalogue is passed into these functions rather than read from the
database inside them, so the whole pass can be tested against a catalogue of
three URLs with no API key, no network and no database — see
`tests/integrity.test.ts`.

---

## 7. The AIsa client

`lib/aisa.ts` is the only place that talks to AIsa.

**Every endpoint was read from AIsa's published OpenAPI document**
(`https://aisa.one/openapi.yaml`) — the path, the method, the required
parameters and the response envelope. Nothing here is guessed. The document was
downloaded and parsed again on 8 December 2026, and §9 records exactly what
BuyWise sends against what the document publishes.

| Function | Endpoint | Used by |
| --- | --- | --- |
| `scrapePage` | `POST /apis/v1/firecrawl/scrape` | Product Detective, Price Hunter, Reality Checker, Alternative Finder |
| `webSearch` | `POST /apis/v1/firecrawl/search` | Product Detective, Review Investigator, Reality Checker, Alternative Finder |
| `redditSearch` | `GET /apis/v1/reddit/search` | Review Investigator |
| `redditComments` | `GET /apis/v1/reddit/post/comments` | Review Investigator |
| `youtubeSearch` | `GET /apis/v1/youtube/search` | Review Investigator |
| `ebaySearch` | `GET /apis/v1/ebay/search` | Price Hunter, Alternative Finder |

`fullTextSearch` (`GET /apis/v1/search/full`) is implemented and documented
but **not used by any agent**: the live endpoint answered `404 not_found` on
every attempt during testing, with and without `mkt`/`setLang`.

### Parsing is separated from fetching

`lib/parsers.ts` holds pure functions — no I/O, no environment, no network.
Each API function delegates to its parser:

```ts
const response = await aisaRequest<RawEbayResponse>(...);
return parseEbayResponse(response);
```

This is what allows the parsers to be checked against recorded live responses
without spending anything, and it is why `tests/fixtures/` contains real
AIsa responses rather than hand-written ones.

### The parsers refuse to guess

- `parsePrice()` accepts only unambiguous prices — a plain number, or a number
  with a currency symbol or code. `"Free delivery in 2-4 days"` is rejected
  rather than scraped for digits. `"1.234,56"` is rejected rather than guessed
  at, because guessing which convention a retailer used would scale the price
  by a thousand.
- `shippingFromText()` reads `"Free delivery in 2-4 days"` as 0, and reads a
  currency-marked amount out of `"+$8.95 delivery"` — but only when it is the
  only amount in the phrase. `"$5 delivery + $3 handling"` is left unknown.
- Reddit permalinks come back relative; the parser makes them absolute,
  because the comments endpoint needs an absolute URL.
- A comment with an empty body is dropped rather than rendered as a blank.

### Budget controls

Every call carries:

- `X-AISA-Max-Price-USD` — the per-request cap;
- `Idempotency-Key` — so a retry cannot double-charge;
- a 40-second timeout, shortened further when the run's remaining time is
  shorter than that;
- up to two attempts, with exponential backoff, **only** for 429 and 5xx.

Locally, `lib/spend.ts` enforces a per-run cap and a per-UTC-day cap, and
records every call's cost in the `aisa_calls` table, attributed to its run.
AIsa reports what a call cost in **credits** — Firecrawl's endpoints report
`creditsUsed`, Reddit's report `credits_charged` — and those are what the
run's totals count; the eBay and YouTube endpoints report nothing, and a
figure that was not reported is never guessed at.
A budget limit is never retried — retrying it would only spend more time and
more money. Neither is a request that ran out of time: a slow page will not
be any faster the second time, and the retry would eat the run's window.

### The research budget

`lib/budget.ts` holds one budget per run, in the process that runs the
research, and every research tool consults it before it spends anything.
A tool that is refused is not an error: it tells the model the window is
closed, and the model writes up what it already has.

The budget is bounded three ways.

**Time.** The run has a deadline, and each phase a shorter one. `beginRun`
anchors the deadline to the moment the link was submitted rather than to the
first lookup, so the model's own first turn is inside the promise the
interface makes. `beginPhase` gives the phase the smaller of its own window
and what is left of the run, so a phase can never outlive the run.

Each phase has **three** deadlines, and the sequence between them is what
makes the report usable:

- the **lookup window** — when new paid lookups stop. From that moment every
  tool refuses and says so in terms the model acts on: *do not look anything
  else up, write your final answer now*;
- the **request deadline** — a short tail later (10 s by default), when a
  lookup that is *already running* must have finished. The timeout on each
  upstream request is clamped to this deadline rather than to the lookup
  window, so a slow page that has already been paid for still arrives and is
  still used. Without that, a phase boundary would throw away the finding it
  had just paid for;
- the **answer deadline** — later still, when the agent's answer must be
  complete (`RESEARCH_ANSWER_MS`, and `RESEARCH_DECIDE_BUDGET_MS` for the
  Decision Agent). This is the time the model needs to turn what it found
  into its report, and it is deliberately generous: a section that is cut off
  half-written is a section the reader never sees.

The agent's turn is cut a couple of seconds after the answer deadline, and
never later than the end of the run.

The same bound applies to the model turns. `askAgent` sends each turn with
its own abort signal and gives it what is left of the turn deadline; when
that closes the turn is aborted and reports itself as cancelled, so the
orchestrator records a gap and moves on instead of waiting for a model that
has stopped answering.

The decision's share of the run is **reserved**: the research phase's turn
deadline is capped at `run deadline − RESEARCH_DECIDE_RESERVE_MS`, so a slow
research phase cannot leave the report without a recommendation. The reserve
never takes more than half of what is left, so a run that is nearly over
still leaves the last phase a share of it.

**Credit.** A cap on the paid AIsa lookups one run may make, and a smaller
cap for one agent — so no single agent can spend the run's allowance on its
own. Every primitive checks the run's cache first, so a page or a query that
has already been paid for is served from memory and costs nothing: two
agents asking for the same retailer page share one call.

**Attention.** The per-agent cap keeps one agent from spending its whole
window on one source. Each subagent's instructions tell it to search before
it reads, never to read the same page twice, never to open a video watch
page, and to stop and report when its lookups are refused.

The Decision Agent makes no paid lookups at all — it reads what the other
five agents found and reasons about it, on MiniMax.

---

## 8. MiniMax

MiniMax exposes an OpenAI-compatible API at `https://api.minimax.io/v1`, so
BuyWise reaches it through `@ai-sdk/openai-compatible`.

Two models are configured in `lib/model.ts`, each with `auth.getToken` reading
the key from the environment at call time:

| Model | Default | Used by |
| --- | --- | --- |
| `MiniMax-M4` | `MINIMAX_REASONING_MODEL` | Reality Checker, Decision Agent |
| `MiniMax-M3.1-Flash` | `MINIMAX_FAST_MODEL` | Product Detective, Price Hunter, Review Investigator, Alternative Finder |

`MINIMAX_REASONING_MODEL=MiniMax-M3` restores the previous generation.

### The reasoning effort

Every agent runs at `reasoning: "low"`. eve forwards that level to the AI SDK
call, and the OpenAI-compatible provider sends it as `reasoning_effort` — so
MiniMax, not eve, decides what it means.

This is a measured decision, not a default. `scripts/minimax-latency.mjs`
calls the live API with the Decision Agent's own prompt:

| Model | Effort | Time | Answer |
| --- | --- | --- | --- |
| `MiniMax-M4` | provider default | 111 s | truncated — the token budget went on reasoning |
| `MiniMax-M4` | `low` | 23 s | complete |
| `MiniMax-M3.1-Flash` | provider default | 84 s | complete |
| `MiniMax-M3.1-Flash` | `low` | 22 s | complete |

The default effort does not merely take longer: it spends the whole
completion budget on reasoning tokens and returns an empty answer. A low
effort is faster *and* returns more of the report, so it is what the agents
use.

### How an agent is asked for a structured result

This was read out of eve's own source rather than assumed. eve does **not** ask
the provider for `response_format` — it registers a tool named `eve__reply`
whose input schema *is* the requested schema, and the turn ends when the model
calls it (`node_modules/eve/dist/src/harness/final-output.js`). So the only
capability BuyWise needs from MiniMax here is tool calling, which the
OpenAI-compatible API provides.

It also makes the fallback path meaningful rather than decorative: if the model
answers in prose instead of calling the tool, `lib/structured.ts` finds the JSON
inside the reply — fenced, embedded in a sentence, or as the whole reply — and
if there is no JSON at all, that section of the report is left empty and says
so. It is never filled in with something plausible.

---

## 9. What was verified, and when

Nothing here was written from memory of an API. On **8 December 2026** the
following was checked against the vendors' own published documents.

**AIsa.** The published OpenAPI document (`https://aisa.one/openapi.yaml`,
31 MB) was downloaded and parsed. Every path, method, parameter name and enum
value BuyWise sends was read out of it:

| What BuyWise sends | What the document says |
| --- | --- |
| `POST /apis/v1/firecrawl/scrape` — `{url, proxy: "basic", formats: ["markdown"]}` | the body requires `url` and `proxy`; `proxy` has the single permitted value `basic`; `formats` permits `["markdown"]` |
| `POST /apis/v1/firecrawl/search` — `{query, limit}` | the body requires `query`; `limit` defaults to 10 |
| `GET /apis/v1/reddit/search` — `query, limit, sort=relevance, timeframe=all, filter=posts` | `filter` is `comments` or `posts`; the description carries the provider's own enums for `sort` (`relevance`, `new`, `top`, `comment_count`) and `timeframe` (`all`, `day`, `week`, `month`, `year`) |
| `GET /apis/v1/reddit/post/comments` — `url` | the query takes `url` |
| `GET /apis/v1/youtube/search` — `engine=youtube, q, gl, hl` | `engine` must be `youtube`; `q` is required |
| `GET /apis/v1/ebay/search` — `engine=ebay_search, q, country=US, include_related_results=true, sort_by=price_low_to_high` | `engine` must be `ebay_search`; `country` is a list of country codes containing `US`; `include_related_results` is the string `true`; `sort_by` permits `price_low_to_high` |
| `GET /apis/v1/search/full` — `q, count` | `q` is required |

**MiniMax.** The model ids, the base URL, the endpoint and the auth header
come from MiniMax's own API reference
(`platform.minimax.io/docs/api-reference/text-post`): `MiniMax-M4`,
`MiniMax-M3.1-Flash` and `MiniMax-M3` are the documented request models; the
base URL is `https://api.minimax.io/v1`; the chat endpoint is
`/v1/chat/completions`; the key travels in the `Authorization: Bearer` header.
A live probe of that endpoint confirmed the path and the header together — it
answered `401 login fail: Please carry the API secret key in the 'Authorization'
field of the request header (1004)`.

---

## 10. Storage

`node:sqlite`, WAL mode, one file at `data/buywise.db` by default.

| Table | What it holds |
| --- | --- |
| `runs` | One row per research run: the URL, the product name, the status, the verdict, the cost, the error. |
| `reports` | The finished report, as JSON. |
| `sources` | The sources cited by a report. |
| `events` | The activity stream the interface shows — one row per page read, search run and agent start/finish. |
| `catalog_sources` | The global source catalogue. The only table a research tool writes to. |
| `catalog_refs` | Which catalogue sources belong to which run. |
| `aisa_calls` | Every AIsa call: the endpoint, the cost, the timestamp, the run. |

`events` is what makes the research workspace honest: the activity shown is a
record of calls that actually happened, not a progress bar with a number on it.
There are no invented percentages anywhere in the interface.

---

## 11. The interface

Four pages, one light theme, no chat box.

| Page | What it is for |
| --- | --- |
| `/` | The landing page. The product URL input is the primary interaction; everything else is subordinate to it. |
| `/research/[runId]` | The research workspace. Shows the agents' real activity as it happens — the pages read, the searches run — and links to the report when it is ready. |
| `/report/[runId]` | The report. One section per agent, with the price comparison, the review themes, the claim check, the alternatives and the verdict. Every fact links to its source. |
| `/history` | Past runs, with their verdict, cost, duration and source count. |

Two presentation rules carry most of the design weight:

- **Verified and estimated are visually distinct.** A price read from a
  retailer page is marked verified; a price inferred from a snippet or a
  listing is marked estimated and says so.
- **Missing data is visible.** A section with nothing in it says why, and
  lists what could not be established. It does not render as an empty card.

---

## 12. Deliberate non-goals

- **No scraping of our own.** Everything goes through AIsa's documented APIs.
- **No second database, no queue, no cache service.** SQLite and the agent
  runtime are enough.
- **No chat interface.** The user pastes a link and reads a report. A chat
  box would suggest a different product.
- **No percentage-based progress.** The interface shows what the agents did,
  not a number that ticks up.
- **No agent whose only purpose is to exist.** Six agents, six jobs.
