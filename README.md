# BuyWise

**Paste a product link. Get a buying recommendation with receipts.**

BuyWise takes any product URL — an Amazon listing, a brand's own store page, a
Best Buy product page, a Flipkart listing — and investigates that product across
the internet. It finds the same product at other retailers, compares prices,
reads what owners actually report, checks whether the marketing claims survive
independent testing, looks for genuine alternatives, and then says whether to
buy.

Every price, rating, quote and specification in the report is linked to the
page it came from, with the time it was retrieved. Nothing is written from
memory. Where evidence is missing, the report says so and names the gap.

Built for the [eve Builder Challenge](https://eve.dev/challenge) on
**eve**, **AIsa** and **MiniMax**.

![BuyWise landing page](docs/screenshots/landing.png)

---

## Table of contents

- [What it does](#what-it-does)
- [The honesty mechanism](#the-honesty-mechanism)
- [Architecture](#architecture)
- [The six agents](#the-six-agents)
- [Getting started](#getting-started)
- [Environment variables](#environment-variables)
- [Running it](#running-it)
- [Tests](#tests)
- [Project layout](#project-layout)
- [API](#api)
- [Cost and rate controls](#cost-and-rate-controls)
- [Security](#security)
- [Screenshots](#screenshots)
- [Demo video script](#demo-video-script)
- [What is not done yet](#what-is-not-done-yet)
- [License](#license)

---

## What it does

Give BuyWise a link to a product you are considering. It answers six
questions, in this order:

| # | Question | Agent |
| --- | --- | --- |
| 1 | **What exactly is this?** Which product, which variant, which model number? | Product Detective |
| 2 | **What does it cost everywhere?** | Price Hunter |
| 3 | **What do owners actually report?** | Review Investigator |
| 4 | **Do the claims hold up?** | Reality Checker |
| 5 | **What else should I look at?** | Alternative Finder |
| 6 | **Should I buy it?** | Decision Agent |

The order matters. Questions 2–5 all depend on question 1, because a price is
meaningless without knowing it is the *same* product: a 512 GB model must
never be priced against a 256 GB one, and "the XM5 in black" must never be
compared against "the XM5 in silver". The Product Detective establishes the
variant and its distinguishing attributes once, and the four research agents
reuse that result instead of each working it out again.

Questions 2–5 do not depend on each other, so they run at the same time.

---

## The honesty mechanism

A buying recommendation is only worth reading if the evidence behind it is real.
BuyWise does not ask a model to "be careful" — it makes fabrication
mechanically impossible at four checkpoints.

### 1. Only a tool can mint a source id

Every research tool writes to a global source catalogue and gets back a short
id (`s1`, `s2`, …). The ids are minted by the ledger, never by a model. Agents
cite those ids in their structured output; they cannot mint one themselves.

```
tool call ──► lib/sources.ts ──► catalog_sources table ──► id "s7"
                                                            │
agent output cites "s7" ◄──────────────────────────────────┘
```

### 2. Every citation is validated before the report is stored

The orchestrator collects every id the report cites and checks it against the
catalogue. Unknown ids — the shape a hallucinated citation takes — are dropped,
and the count of dropped citations is recorded on the run.

`lib/report.ts` → `pruneSourceIds()`

### 3. Any URL in prose that no tool returned is removed

Agents write prose as well as structured fields. A URL that appears in a
sentence but not in the catalogue was written from memory, so it is stripped
and replaced with a visible marker.

`lib/report.ts` → `stripUnverifiedUrls()`

### 4. A price is only shown if the page it came from can be named

Every listing and every alternative must point at a URL the catalogue holds.

- A listing whose URL no tool ever returned is **removed**. The report says
  how many were removed and why.
- A listing whose page is known but which cites no source for that page keeps
  its place but loses its **verified** flag.
- The cheapest price is **recomputed** from the listings that survive, so the
  report never goes on calling a removed listing the cheapest.

`lib/report.ts` → `verifyOfferUrls()`, `verifyAlternativeUrls()`

### 5. A theme that cannot be attributed does not appear

A review quote must carry the ref of the page it was written on. If every
quote under a theme loses its citation, the theme goes with them — and the
corroboration count is recounted from the quotes that survive, so "recurring"
means recurring among sources the report can actually name.

`lib/report.ts` → `pruneSourceIds()`

### What this means in practice

- A price that cannot be parsed is **absent**, not zero and not guessed.
  `parsePrice()` in `lib/parsers.ts` rejects anything it would have to infer —
  `"Free delivery in 2-4 days"` is not a $2 shipping cost, and a European
  `"1.234,56"` is not $1.23.
- A missing fact is **named**, not replaced. Every agent has an honest fallback
  (`emptyPrices()`, `emptyReviews()`, `emptyReality()`, `emptyAlternatives()`,
  `emptyDecision()`) that produces a valid section explaining what is missing.
- A review is **never** automatically labelled fake. The Reality Checker is
  instructed to compare *test conditions* before calling two sources a
  contradiction.
- A confidence score is always accompanied by what would change it.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│  Browser — Next.js 16 App Router (light theme, React 19)        │
│  landing · research workspace · report · history                 │
└───────────────────────────┬─────────────────────────────────────┘
                            │  fetch (no API key ever reaches here)
┌───────────────────────────▼─────────────────────────────────────┐
│  eve/next — hosts the agent service, proxies /eve/v1/*          │
│                                                               │
│  agent/channels/research.ts                                    │
│    POST /eve/v1/research/runs                                   │
│      · rate limit · URL validation · concurrency cap            │
│      · creates an eve session (the run id IS the session id)   │
│      · supervises the run to its end                            │
└───────────────────────────┬─────────────────────────────────────┘
                            │
┌───────────────────────────▼─────────────────────────────────────┐
│  eve — durable agent runtime                                    │
│                                                               │
│  Root agent ──► research-product (workflow tool)                │
│                    │                                            │
│                    ├─► Product Detective                         │
│                    ├─► Price Hunter        ─┐                   │
│                    ├─► Review Investigator  ─┤  run in parallel  │
│                    ├─► Reality Checker      ─┤                   │
│                    ├─► Alternative Finder   ─┘                   │
│                    └─► Decision Agent (reads the other five)    │
└───────────────────────────┬─────────────────────────────────────┘
                            │  AIsa REST (Bearer, server-side only)
┌───────────────────────────▼─────────────────────────────────────┐
│  AIsa — firecrawl scrape · firecrawl search · reddit search ·  │
│          reddit comments · youtube search · ebay search         │
└─────────────────────────────────────────────────────────────────┘

  MiniMax ──► reasoning (MiniMax-M4) and extraction (MiniMax-M3.1-Flash)
              via MiniMax's OpenAI-compatible endpoint

  Storage ──► node:sqlite (node:sqlite DatabaseSync, WAL)
              runs · reports · sources · events · catalog_sources
              catalog_refs · aisa_calls
```

### Why this shape

- **The browser never holds a key.** AIsa and MiniMax are called only from the
  eve agent process. The web app talks to the agent over one internal HTTP
  seam and knows nothing about either provider.
- **A run id is an eve session id.** The session is created *without* running
  a turn, and the database row is written before the message is sent. There is
  no window in which an agent's first progress event refers to a run that does
  not exist yet.
- **SQLite, not a database server.** `node:sqlite` is in the Node standard
  library. The same file is shared by the Next.js server and the eve agent
  process, so there is no second service to run and no migration to write.
- **No scraping of our own.** Every retrieval goes through AIsa's documented
  APIs, which is both a robots-policy decision and a legal one.

### Verified against the vendors' own documentation

No endpoint, model id or request format in this project was written from
memory. On 8 December 2026:

- **AIsa** — AIsa's published OpenAPI document was downloaded and parsed. Every
  path, method, parameter name and enum value BuyWise sends was read out of it
  (including `proxy: "basic"` for the scrape, `engine=youtube` and
  `engine=ebay_search`, and `include_related_results` being the *string*
  `"true"`). `docs/architecture.md` §9 records the whole table.
- **MiniMax** — the model ids (`MiniMax-M4`, `MiniMax-M3.1-Flash`,
  `MiniMax-M3`), the base URL, the `/v1/chat/completions` path and the
  `Authorization: Bearer` header all come from MiniMax's API reference. A live
  probe confirmed the endpoint and the header.
- **eve** — the way an agent is asked for structured output was read out of
  eve's source: eve registers a tool named `eve__reply` whose input schema is
  the requested schema, rather than asking the provider for `response_format`.
  So the only thing MiniMax has to do here is tool calls.

---

## The six agents

Each agent has one job, a small set of tools, and a schema its output must
match. They share the Product Detective's result rather than re-researching it.

| Agent | Model | What it does | What it must never do |
| --- | --- | --- | --- |
| **Product Detective** | fast | Reads the product page, establishes brand/model/variant and the specs the page actually states. | Guess a variant. Record a spec the page does not state. |
| **Price Hunter** | fast | Finds the product at other retailers and marketplaces, prices them, checks availability. | Price a different variant. Present an estimate as verified. |
| **Review Investigator** | fast | Reads retailer reviews, forum threads and video reviews; groups findings into recurring themes with frequency and sources. | Treat one complaint as a pattern. Summarise without quoting. |
| **Reality Checker** | reasoning | Checks the marketing claims against independent tests and documentation. | Call different test conditions a contradiction. Label a review fake. |
| **Alternative Finder** | fast | Finds products that compete with this one for the same buyer, and prices them. | List something in the same category that does not compete. |
| **Decision Agent** | reasoning | Reads the other five and produces the verdict, risks and gaps. | State a price, rating or statistic that is not in the findings. |

The Reality Checker and the Decision Agent — the two that have to *adjudicate*
rather than extract — run on the **reasoning** model. The other four run on the
**fast** model. That split is the main cost lever in the system.

---

## Getting started

### Requirements

- **Node.js 22.13 or newer** — the app's own code needs 22.13+ (`node:sqlite`
  without a flag). Verified running on 22.16.0.
  eve 1.10's CLI declares `engines.node: ">=24"` and refuses to start below it.
  `npm run dev` does not depend on that CLI: `scripts/dev.mjs` starts the
  agent through eve's own entry point and points the app at it, so the app
  runs on 22.13+ as well. If a Node 24+ *is* installed, the launcher uses it
  and eve/next starts the agent the usual way.
  The **production build** (`npm run build`) does run eve's CLI, so it needs
  Node 24+.
- An **AIsa** API key — <https://aisa.one>
- A **MiniMax** API key — <https://platform.minimax.io>

### Install

```bash
git clone https://github.com/Joystonm/buywise.git
cd buywise
npm install
```

### Configure

```bash
cp .env.example .env.local
```

Then fill in the two keys in `.env.local`:

```ini
AISA_API_KEY=your_aisa_api_key_here
MINIMAX_API_KEY=your_minimax_api_key_here
```

`.env.local` is git-ignored. Every value in `.env.example` is a placeholder —
no secret is committed, and no secret is read in the browser.

The keys are read lazily, at the moment a run needs them, so the app still
starts and the pages still render without them — a research run is what fails,
and it fails with the reason recorded. **Restart the dev server after you add
or change `.env.local`**: the Next.js server and the eve agent process both
read the file when they start, not on every request.

### Run

```bash
npm run dev
```

`eve/next` starts the agent alongside the Next.js server and proxies
`/eve/v1/*` to it. Open <http://localhost:3000>, paste a product link, and
press **Research**.

The command runs through `scripts/dev.mjs`, which starts the agent and the
app together and stops both when either one ends — so there is one server,
not two, and no stray process left behind.

To spend no AIsa credit while you look around, set `AISA_ENABLED=false` in
`.env.local` and restart: the research API then refuses to start a run and
says so, nothing is fetched, and nothing is charged.

### Run it as a production build

```bash
npm run build     # eve build && next build
npm start         # serves the build, agent included
```

The production path needs **Node.js 24 or newer**: eve's own CLI builds the
agent (`eve build` writes `.output/server/index.mjs`, which `next start` then
serves), and eve 1.10 declares `engines.node: ">=24"`. The development path
does not — `npm run dev` starts the agent without that CLI, so it runs on
Node 22.13+.

---

## Environment variables

Every variable is optional except the two keys, which have no default and
fail loudly when missing.

| Variable | Required | Default | What it does |
| --- | --- | --- | --- |
| `AISA_API_KEY` | **yes** | — | Bearer token for AIsa's REST API. Server-side only. |
| `AISA_BASE_URL` | no | `https://api.aisa.one` | AIsa's REST base URL. |
| `AISA_ENABLED` | no | `true` | Set to `false` to switch off every AIsa call: the research API refuses to start a run, nothing is fetched and nothing is charged. |
| `MINIMAX_API_KEY` | **yes** | — | Bearer token for MiniMax's OpenAI-compatible API. Server-side only. |
| `MINIMAX_BASE_URL` | no | `https://api.minimax.io/v1` | MiniMax's base URL. |
| `MINIMAX_REASONING_MODEL` | no | `MiniMax-M4` | The model the Reality Checker and Decision Agent use. Set to `MiniMax-M3` for the previous generation. |
| `MINIMAX_FAST_MODEL` | no | `MiniMax-M3.1-Flash` | The model the extraction agents use. |
| `DATABASE_PATH` | no | `./data/buywise.db` | The SQLite file, relative to the repository root. |
| `AISA_MAX_PRICE_PER_REQUEST_USD` | no | `0.25` | Cap sent to AIsa as `X-AISA-Max-Price-USD` on each request. |
| `AISA_MAX_PRICE_PER_RUN_USD` | no | `1.50` | Cap across one research run. |
| `AISA_MAX_DAILY_USD` | no | `5.00` | Cap across one UTC day. |
| `RESEARCH_RUN_BUDGET_MS` | no | `165000` | Wall-clock budget for one whole research run. The run starts when the link is submitted, so this covers the model's first turn too. |
| `RESEARCH_IDENTIFY_BUDGET_MS` | no | `20000` | Lookup window for the identifying phase. Reading the product page is the slowest lookup of the run. |
| `RESEARCH_PARALLEL_BUDGET_MS` | no | `20000` | Lookup window for the four parallel research agents. They run at the same time, so they share it. |
| `RESEARCH_DECIDE_BUDGET_MS` | no | `35000` | How long the Decision Agent may take to write its answer. The Decision Agent makes no paid lookups, so this is pure model time. |
| `RESEARCH_ANSWER_MS` | no | `25000` | How long a research agent may take to write its answer, after its lookup window closes. |
| `RESEARCH_DECIDE_RESERVE_MS` | no | `40000` | The share of the run kept back for the decision, so a slow research phase still leaves time for a recommendation. |
| `RESEARCH_MAX_CALLS_PER_RUN` | no | `20` | Paid AIsa lookups one whole run may make. |
| `RESEARCH_MAX_CALLS_PER_AGENT` | no | `5` | Paid AIsa lookups one agent may make. No single agent can spend the run's whole allowance. |
| `AISA_CALL_TIMEOUT_MS` | no | `40000` | Timeout on one AIsa request. A request still running when the run's remaining time is shorter is cut short. |
| `RATE_LIMIT_PER_MINUTE` | no | `20` | Research runs one caller may start per minute. |
| `MAX_URL_LENGTH` | no | `2000` | The longest product link accepted. |

Both the Next.js server and the eve agent read the same `.env.local` from the
repository root. A value already present in the real environment always wins
over the file.

---

## Running it

```bash
npm run dev          # Next.js + the eve agent service
npm run build        # production build (Node 24+ — it runs eve's CLI)
npm start            # serve the production build
npm test             # the test suite
npm run typecheck    # all three TypeScript projects
```

`npm test` compiles the test build with `tsc` and runs it under Node's
built-in test runner. It needs no API key, no network and no running agent.

---

## Tests

```
tests/
  parsers.test.ts      18 tests — response parsing against live AIsa recordings
  evidence.test.ts      8 tests — the source ledger and citation validation
  integrity.test.ts    17 tests — the final integrity pass on the report
  url-guard.test.ts    11 tests — SSRF and URL validation
  fixtures/            trimmed recordings of real AIsa API responses
```

**The fixtures are recordings, not guesses.** Each file is a trimmed response
from a live call to AIsa's real REST endpoint, captured on 8 December 2026 —
see [`tests/fixtures/README.md`](tests/fixtures/README.md) for which endpoint
each one came from and why each was kept.

That matters because two of the bugs these tests pin down were only visible in
real responses:

- eBay sends shipping as a **phrase** — `"Free delivery in 2-4 days"` — so a
  naive parser read it as $2.
- Reddit returns a **valid response with no comments** for a permalink that
  does not exist (`success: true`, title "Page not found", empty array). The
  report must say "no discussion found", not fail and not invent comments.

The URL guard is covered by hostile-input tests: loopback, RFC 1918, link-local
and CGNAT addresses, IPv6 loopback and unique-local, cloud metadata hosts,
internal suffixes, `file:`/`javascript:`/`data:` schemes, embedded credentials
and non-standard ports are each refused with a specific reason.

The integrity tests are the ones that hold the no-fabrication promise in
place. They build a catalogue by hand and check what survives it: a URL the
catalogue never returned is stripped from the prose; a price whose page was
never retrieved is removed from the report; an offer whose page cannot be
named loses its verified flag; a quote that cannot be attributed takes its
whole theme with it; a theme's corroboration is recounted from the quotes
that survive; and the cheapest price is recomputed after a listing is removed,
so the report never goes on calling a removed listing the cheapest.

---

## Project layout

```
buywise/
├── agent/                     the eve agent project
│   ├── agent.ts               root agent — one tool: research-product
│   ├── instructions.md
│   ├── channels/
│   │   ├── research.ts        the REST API the web app talks to
│   │   └── eve.ts             default eve channel
│   ├── tools/
│   │   └── research-product.ts  the orchestrator workflow
│   └── subagents/             the six research agents
│       ├── product-detective/
│       ├── price-hunter/
│       ├── review-investigator/
│       ├── reality-checker/
│       ├── alternative-finder/
│       └── decision-agent/
│       └── */tools/           each agent's own tools
│
├── lib/                       shared, framework-free code
│   ├── aisa.ts                the AIsa client
│   ├── parsers.ts             pure response parsers (no I/O)
│   ├── evidence.ts            the source ledger — the anti-fabrication core
│   ├── sources.ts             the catalogue, backed by SQLite
│   ├── db.ts                  schema and queries (node:sqlite)
│   ├── schemas.ts             zod schemas for every structured output
│   ├── report.ts              fallbacks and the integrity pass
│   ├── url-guard.ts           SSRF and URL validation
│   ├── spend.ts               per-request / per-run / per-day caps
│   ├── rate-limit.ts
│   ├── structured.ts          structured-output extraction and repair
│   ├── model.ts               MiniMax models for eve
│   └── env.ts                 every secret, read from the environment
│
├── apps/web/                  the Next.js app
│   ├── app/page.tsx           landing
│   ├── app/research/[runId]/  the research workspace
│   ├── app/report/[runId]/    the research report
│   ├── app/history/           research history
│   └── app/_components/
│
├── tests/                     the test suite and its fixtures
├── docs/
│   ├── architecture.md
│   ├── demo-script.md
│   ├── launch-post.md
│   └── screenshots/
├── .env.example               placeholders only
└── package.json
```

---

## API

The web app talks to the agent service over four routes. All of them live
behind the eve/next proxy, so they are same-origin from the browser's point of
view.

| Method | Route | What it does |
| --- | --- | --- |
| `POST` | `/eve/v1/research/runs` | Start a run. Body: `{ "productUrl": "..." }`. Returns `202` with `{ runId, status }`. |
| `GET` | `/eve/v1/research/runs` | List recent runs, newest first. |
| `GET` | `/eve/v1/research/runs/:runId` | Run status plus its event stream. |
| `GET` | `/eve/v1/research/runs/:runId/report` | The finished report. `404` if there isn't one. |
| `DELETE` | `/eve/v1/research/runs/:runId` | Cancel a running run and delete its record. |

Example:

```bash
curl -X POST http://localhost:3000/eve/v1/research/runs \
  -H 'Content-Type: application/json' \
  -d '{"productUrl":"https://electronics.sony.com/audio/headphones/headband/p/wh1000xm5-b"}'
```

---

## Cost and rate controls

The spec asked for sensible token usage, not a demonstration of multi-agent
fan-out. Three things keep the cost down:

1. **The Product Detective's result is reused.** The four research agents are
   handed the identity block; they do not each identify the product again.
2. **Independent work runs in parallel**, so a run's wall-clock time is the
   slowest agent, not the sum of all six.
3. **The fast model does the extraction.** Only the Reality Checker and the
   Decision Agent — the two that have to adjudicate — run on the reasoning
   model.

Every agent runs at a **low reasoning effort**, and that is a measured
decision rather than a default. MiniMax's default effort spends the whole
token budget thinking: on the Decision Agent's own prompt it took **111
seconds** and returned a truncated report, because the reasoning used up the
budget before a word of the answer was written. The same prompt at a low
effort took **23 seconds** and returned the whole report. `scripts/minimax-latency.mjs`
measures this against the live API.

On top of that, every AIsa call is bounded three ways:

- a per-request cap, sent to AIsa as `X-AISA-Max-Price-USD`;
- a per-run cap and a per-UTC-day cap, enforced locally;
- an `Idempotency-Key` on every call, so a retry cannot double-charge.

A run that keeps searching cannot drain the day's budget on its own. Every
call's cost is recorded in the `aisa_calls` table and attributed to its run,
and the run's total cost is shown in the interface.

AIsa reports its spend in **credits**, not in dollars, so the interface shows
the honest number: how many paid lookups the run made, and how many credits
they cost. The dollar caps above are still sent to AIsa on every request.

### The research budget

A run is also bounded in **time** and in **lookups**, so it always finishes
inside the time the interface promises and never spends more credit than it
was given. `lib/budget.ts` holds the budget for the run, and every research
tool consults it *before* it sends anything:

- **Time.** The run has a wall-clock budget (`RESEARCH_RUN_BUDGET_MS`), and
  each phase a shorter one — the identifying phase, then the four parallel
  agents, then the decision. A phase can never run past the end of the run.
  The clock starts when the link is submitted, so the model's first turn is
  inside the promise too. Every model turn is cut short when the window
  closes, so an agent that stops answering cannot hold the run open.
- **Three deadlines per phase.** The *lookup window* is when new paid lookups
  stop. The *request deadline* is a short tail later, when a lookup that is
  already running must have finished — a page that has already been paid for
  is never thrown away. The *answer deadline* is later still, when the agent's
  answer must be complete: a section that is cut off half-written is a section
  the reader never sees. The turn is cut a moment after that, and never later
  than the end of the run. The research phase keeps the decision's share of the
  run back, so a slow research phase still ends with a recommendation.
- **Lookups.** One cap for the whole run and a smaller one for each agent, so
  no single agent can spend the run's allowance on its own.
- **The cache.** A page or a query that has already been fetched is served
  from the run's cache and costs nothing. Two agents asking for the same
  retailer page share one call.
- **Clamped timeouts.** One AIsa request is cut short when the run's
  remaining time is shorter than the request's own timeout, so a slow
  upstream service cannot push the run past its budget.

A refused lookup is not an error. The agent is told its lookups are used up
and writes up what it already has — the report is thinner, but it is finished
and it is true.

---

## Security

- **No secret ever reaches the browser.** AIsa and MiniMax are called only
  from the server-side agent process.
- **`.env.example` contains placeholders only**, and `.env.local` is
  git-ignored.
- **Every URL is validated before it is forwarded** — SSRF guard covering
  loopback, private, link-local, CGNAT and multicast ranges, IPv6 equivalents,
  cloud metadata hosts, internal suffixes, non-`http(s)` schemes, embedded
  credentials and non-standard ports.
- **The web API is rate-limited** per caller, and caps concurrent research runs.
- **All upstream calls have a timeout** (40s, and shorter still when the
  research run is close to its deadline) and bounded retries (429 and 5xx
  only — a budget limit is never retried, and neither is a request that ran
  out of time).
- **Logs contain no user data.** A submitted URL is a product link, and only
  the product link and the run's own identifiers are recorded.

---

## Screenshots

| | |
| --- | --- |
| ![Landing](docs/screenshots/landing.png) | ![History](docs/screenshots/history.png) |
| The landing page — the product URL input is the only thing on it. | Research history, with the verdict, cost and source count of every past run. |

*Screenshots of the research workspace and the report are not included yet,
because they have to come from a completed run and there has not been one.
See [What is not done yet](#what-is-not-done-yet).*

---

## Demo video script

The full script is in [`docs/demo-script.md`](docs/demo-script.md). In short,
it is 90 seconds:

1. **0:00–0:10** — the landing page, one input, one button.
2. **0:10–0:20** — paste a product link and press **Research**.
3. **0:20–0:50** — the workspace, showing the six agents starting, the pages
   they read and the searches they run, in real time.
4. **0:50–1:15** — the report: price comparison with verified and estimated
   prices marked apart, recurring review themes with their frequency, the claim
   check, the alternatives, and the verdict.
5. **1:15–1:30** — scroll to the sources, and open one to show the receipt.

---

## What is not done yet

Stated plainly, because a demo that hides its gaps is not worth much.

- **The full research path has not been run end to end.** It needs
  `AISA_API_KEY` and `MINIMAX_API_KEY` in `.env.local`. Every individual
  component has been exercised — the AIsa endpoints were called live and their
  real responses are the test fixtures; the MiniMax credential path was
  exercised and shown to fail correctly when the key is absent, with the run
  marked `failed` and the reason recorded, and no report written — but the
  assembled pipeline has not yet produced a report from a real product link.
- **The screenshots of the research workspace and the report** are therefore
  not yet captured from a completed run. They are the first thing to add once
  the keys are in place.
- **Multi-region pricing is not modelled.** Prices are compared in the
  currency the retailer shows; there is no currency conversion.
- **eBay's own search endpoint is used for marketplace listings** rather than
  eBay's Browse API, because that is what AIsa documents. This means eBay
  results carry the same match-confidence caveat as any other marketplace hit.

---

## License

MIT.
