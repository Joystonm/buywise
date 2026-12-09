# BuyWise — demo presentation script

A speaking script for the demo video. Timings are for a **4–5 minute** video.
Every number quoted here was measured on this machine — say them as measured,
and if your live run differs, say the live number instead. That honesty *is*
the product.

---

## Before you record (5 minutes of setup)

1. `npm run dev` — the eve agent and the Next.js app start together
   (`http://localhost:3000`). The dev server builds with webpack on Windows
   because Turbopack's child processes die there; the app is identical either
   way.
2. Have the product URL ready in a text file, e.g.
   `https://www.amazon.in/Casio-G-Shock-GA-2100LXB-1ADR-Analog-Digital-G1815/dp/B0H6Q34X87`
   — or a link you have already run once (see step 3).
3. **Run it once before you record.** A completed run is saved in the history
   and its report is readable instantly, so if the live run misbehaves on
   camera you still have a full report to show. The last run on this machine
   completed in **2m14s** with **16 paid lookups** and **17 credits**.
4. Open the three tabs you will use: the research page, the live run page
   (`/research/<runId>`) and the report page. History (`/history`) lists every
   past run with its verdict, time and cost.

---

## 1. The problem (0:00 – 0:25)

> "Buying a product online is still a research project. You find a link, and
> then you open fifteen tabs: the seller's page, three other retailers, Reddit,
> a review site, a YouTube video — and at the end of that you have a feeling,
> not a decision. The prices you compared might not be the same product. The
> review you read might be about a different variant. Nobody tells you which
> claims are marketing.
>
> BuyWise takes one product link and does that research for you — and shows
> its work, so you can check every number it gives you."

**[SHOW: the home page — one input box, one button.]**

---

## 2. The demo (0:25 – 1:45)

**[SHOW: paste the link, press "Research this product".]**

> "I am pasting a link to a Casio G-Shock on Amazon.in. That is all the input
> there is. No filters, no search box, no list of stores to pick from."

**[SHOW: the live run page. The activity feed fills in as the agents work.]**

> "Watch what happens. The page tells me which agent is working and what it
> found — not a fake progress bar, but the actual steps: the product was
> identified, prices were compared, reviews were read, the claims were checked.
> Six agents are working on this right now."

**[Point at the numbers in the header once the run finishes.]**

> "Two minutes and fourteen seconds. Sixteen paid lookups against the web —
> every one of them counted and priced. And a verdict, with a confidence
> score, not a thumbs-up."

**[SHOW: the report. Scroll through it slowly.]**

> "The report has six parts. The identity of the product — the exact model and
> variant, because comparing a 32 GB phone to a 128 GB one is not comparing
> prices. The price table across retailers. What owners actually report, with
> the complaints that recur across independent sources separated from
> one-off comments. The claim check. Genuine alternatives with the trade-off
> each involves. And the verdict: buy, buy with caution, wait, skip, or —
> and this is the one I am proudest of — *insufficient evidence*, which is
> what it says when the research did not establish enough to decide."

> "Every price, rating and quote in that report is a link. Click one. It goes
> to the page the number came from."

**[SHOW: clicking a source link.]**

---

## 3. How it works (1:45 – 3:15)

> "Let me show you the machinery, because the interesting part is *how* it
> researches and *how* it knows when to stop."

### The stack

> "BuyWise is built on **eve**, a filesystem-first agent framework. The
> project is a folder: the agents, their tools and their instructions are
> files you can read. The web app is Next.js 16. The agents run as an eve
> dev server beside it, and the browser never talks to an agent or to AIsa
> directly — everything goes through a server-side channel that validates the
> URL, rate-limits the caller and owns the run."

### The six agents

> "There are six agents, and each one has tools of its own."

> "**One — the Product Detective.** It runs first, alone, because everything
> else depends on it. It answers: which product is this *exactly*? Brand,
> model, the variant that makes two listings different products, the
> specifications the page states. It reads the product page and searches for
> the details the page leaves out."

> "**Two — the Price Hunter.** It finds the same product at other retailers
> and compares price, availability and how confident the match is. The hard
> part here is not finding a cheaper price — it is refusing to count a
> similar-looking product as the same offer. That is why every price row
> carries a match confidence."

> "**Three — the Review Investigator.** It reads what owners actually say:
> review pages, Reddit threads and YouTube videos. Its job is to separate
> the themes that recur across *independent* sources from the ones that
> appear exactly once. A complaint three people on two different sites raise
> is a finding. One comment is an anecdote, and it is labelled as one."

> "**Four — the Reality Checker.** It takes the marketing claims — battery
> life, 'military grade', '30,000 hours' — and checks them against
> independent measurements. It runs on the reasoning model, because the hard
> part is deciding whether two measurements are even comparable. A lab test
> at 20 °C and a forum owner's test in a hot room are not a contradiction,
> and this agent is told so explicitly."

> "**Five — the Alternative Finder.** It looks for products that solve the
> same job, and for each one names the trade-off you would be making.
> Alternatives are a real answer, not a consolation prize."

> "**Six — the Decision Agent.** It reads what the other five found and
> produces the verdict. It has **no research tools at all** — on purpose. It
> must reason over the evidence that was gathered, not go and gather more,
> so the recommendation can never be the product of a sixth errand."

> "Agents two to five run at the same time, because they only need the
> product's identity, not each other."

### Where AIsa comes in

> "**AIsa is the data layer.** BuyWise never scrapes a website itself and it
> has no database of products. AIsa is a set of documented APIs for exactly
> the kinds of source this kind of research needs, and every endpoint BuyWise
> calls was read out of AIsa's published OpenAPI document first — the paths,
> the parameters, the response shapes."

> "It uses five of them. **Firecrawl scrape** to read a page as clean text —
> that is every product page, retailer page and review page it opens.
> **Firecrawl search** for ranked web results. **Reddit search** to find
> threads, and **Reddit comments** to read the discussion inside one. **YouTube
> search** for video reviews — it searches, it never opens the watch page.
> And **eBay search** for live marketplace listings."

> "AIsa reports what a call cost in **credits**, and BuyWise shows that
> honestly: the interface shows how many paid lookups the run made and how
> many credits they cost. When an endpoint reports no cost, the number shown
> is nothing — it is never guessed at."

> "**MiniMax is the reasoning layer.** AIsa finds pages; MiniMax reads them
> and thinks. Two models: MiniMax-M4 for the agents that adjudicate evidence
> — the Reality Checker and the Decision Agent — and MiniMax-M3.1-Flash for
> the four that extract and normalise. Both are OpenAI-compatible, so they
> are reached through the AI SDK."

### How it knows when to stop

> "This is the part I would most like a competitor to copy."

> "A research run is bounded three ways. **Time**: the whole run has a
> 165-second budget, and each phase has its own smaller one, so a run always
> finishes inside the three minutes the interface promises — whatever the
> upstream services do. **Credit**: twenty paid lookups for the whole run and
> five for any one agent, so no single agent can spend the allowance on its
> own. And **attention**: a page or a query already fetched is served from
> the run's cache and costs nothing."

> "Inside a phase there are three deadlines, and the order matters. New
> lookups stop at the lookup window. A lookup already running gets a short
> tail to finish — a page you have already paid for is never thrown away at a
> phase boundary. Then the agent gets its own window to write the answer,
> because a report section cut off half-written is a section nobody sees."

> "When a lookup is refused it is **not an error**. The agent is told its
> lookups are used up and writes up what it already has. The report is
> thinner, but it is finished and it is true."

### Why it does not make things up

> "One rule: nothing is shown that a tool did not return."

> "Every source is registered in an **evidence ledger** when a tool fetches
> it, and it gets an ID — `s1`, `s2` — minted by the ledger, never by a
> model. Agents cite those IDs. Before a report is written, every cited ID is
> checked against the ledger, and an ID that no tool produced is dropped and
> reported as dropped. A hallucinated citation cannot survive that check,
> because it resolves to nothing."

> "And where the research did not establish something, the report says so —
> there is a *gaps* section, and a verdict of *insufficient evidence*."

**[SHOW: the report's gaps section and the sources list.]**

---

## 4. Close (3:15 – 4:00)

> "So: one link in, a buying decision out — in under three minutes, on about
> sixteen paid lookups, with every number in the report traceable to a URL you
> can open.
>
> What I would build next: price history, so 'is this a good price *now*' is
> answerable and not just 'is this the cheapest today'; and a saved-product
> watch, so it tells me when the price it found actually drops.
>
> The code is public — the agents are plain files you can read, and the whole
> research run is a folder."

---

## 5. If they ask (backup answers)

**"How do you know the prices are right?"**
> "Every price carries the URL it came from, and a match confidence, because
> a similar product at a different price is worse than no price at all. The
> report distinguishes the product's own listing from other retailers and
> from marketplace listings."

**"What if the research is wrong?"**
> "It can be, and it says so. The confidence score is on the verdict, the
> gaps section lists what could not be established, and when the evidence
> does not support a decision the verdict is `insufficient_evidence` rather
> than a confident guess."

**"What does it cost to run?"**
> "Sixteen paid lookups, seventeen AIsa credits on the last run — that is
> the real number from the run on screen, and the interface shows it. The
> model side is MiniMax, which is fast and cheap at this scale."

**"Is it a chatbot?"**
> "No. There is no chat. You paste a link and you get a report. The agent
> cannot talk to you because the whole design is one way: a link in, a
> decision out."

**"Why MiniMax and not a bigger model?"**
> "Because the work is extraction and comparison over a handful of pages, not
> open-ended reasoning, and because a fast model means the run finishes in
> two minutes instead of twenty. I measured the reasoning effort on the live
> API: the default spent 111 seconds thinking and returned a truncated
> answer, while a low effort returned the complete report in 23 seconds."

**"How do you keep the agents from running forever?"**
> "The run has a wall-clock budget and a per-phase window, and each phase's
> deadlines are enforced in code before anything is sent upstream. There is
> also a backstop that cancels the session if the run outstays its budget,
> so a run always ends — the interface never spins forever."

---

## Numbers to quote (all measured on this machine)

| Number | Value | Where it came from |
| --- | --- | --- |
| Last full run | **2m 14s** (133,652 ms) | the Amazon.in G-Shock run, `runs.duration_ms` |
| Paid lookups in that run | **16** | `aisa_calls` rows for that run |
| Credits in that run | **17** | `credits` column, summed from AIsa's own reports |
| Sources collected | **11** | `sources` rows for that run |
| Run budget | 165 s | `RESEARCH_RUN_BUDGET_MS` |
| Paid lookups allowed | 20 per run, 5 per agent | `RESEARCH_MAX_CALLS_PER_RUN`, `RESEARCH_MAX_CALLS_PER_AGENT` |
| Decision Agent turn | 23 s at `reasoning: "low"` | measured on the live MiniMax API |
| Same prompt, provider default | 111 s and a **truncated** answer | measured on the live MiniMax API |
| The earlier slow run | 21 minutes, 109 paid calls | the first drogo.in run, from the events table |

If a live number differs from the table, quote the live number and say it
varied — every one of them is measured, and that is the point.
