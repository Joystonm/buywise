# BuyWise — demo video script

**Length:** 90 seconds
**Format:** screen recording, voiceover, no slides
**Subject:** one product, researched live, start to finish

---

## Before you record

- Use a product with **real price variation and a real known defect**, so the
  report has something to say. The Sony WH-1000XM5 is a good subject: it is
  sold at several retailers with different prices, it has a widely-discussed
  hinge weakness, and owner threads are detailed enough to show recurring
  themes.
- Make sure the run completes **before** you start recording, so you can
  replay the recorded run in the workspace without waiting. (The workspace
  replays the real event stream of a finished run — the activity shown is the
  activity that happened.)
- Clear the browser window of anything private. The recording shows tabs,
  bookmarks and the history page.
- 1440×900 or larger, 30fps.

---

## 0:00–0:10 — The problem

**Shot:** the landing page, held still.

**Voiceover:**

> "You find a product you like. But what does it actually cost elsewhere? What
> do people who own it actually say? Is the marketing true?"

**On screen:** the headline — *Know what to buy, and know why.* — and below it,
a single input with a button. Nothing else competes with it.

---

## 0:10–0:20 — The interaction

**Shot:** click the input, paste the product URL, press **Research**.

**Voiceover:**

> "BuyWise takes a link. That's the whole input."

**On screen:** the button changes to a progress state and the page transitions
to the research workspace.

---

## 0:20–0:50 — The agents working

**Shot:** the research workspace, scrolling slowly through the activity.

**Voiceover:**

> "Six agents, each with one job. The Product Detective reads the page and
> pins down the exact model and variant — so nobody compares a 512 gigabyte
> version against a 256. Then four agents work in parallel: prices, reviews,
> claims, alternatives. Finally the Decision Agent reads all of it."

**On screen — the thing to point at:**

- The activity stream is **real**. Every line is a page that was read or a
  search that was run. There is no progress bar with a number on it, and no
  percentage that ticks up.
- The **Price Hunter** line shows offers found and how many were confirmed to
  be the same variant.
- The **Review Investigator** line shows the threads it read.

**Do not rush this section.** It is the difference between "an AI app" and
"an agent that did something".

---

## 0:50–1:15 — The report

**Shot:** the report page, scrolling through the sections.

**Voiceover:**

> "Here's what comes back."

**On screen — in order:**

1. **Price comparison.** A table of retailers with the price, the retailer,
   the match confidence, and the last-checked time.
   > "Prices read from a retailer page are marked verified. Prices inferred
   > from a listing are marked estimated. The report never blends the two."

2. **Review themes.** Recurring complaints with their frequency and the number
   of sources behind them.
   > "One owner mentioning the hinge is an anecdote. Thirty owners mentioning
   > it is a pattern. The report tells you which one it is — and it says when
   > it can't tell."

3. **Reality check.** The claims and what independent testing found.
   > "Different test conditions are not a contradiction, and a review is never
   > labelled fake on its own."

4. **Alternatives**, with what you give up by choosing one.

5. **The verdict**, with the reasoning, the risks, and — importantly — the
   list of what could not be established.

**The moment to hold on:** the "gaps" list. If the report says it could not
find a price at one retailer, that line stays on screen for a second. It is
the most unusual thing in the product and the most convincing.

---

## 1:15–1:30 — The receipts

**Shot:** scroll to the sources list. Click one. The real retailer page opens
in a new tab.

**Voiceover:**

> "And every fact links back to the page it came from. Nothing here was
> written from memory — if a source can't be produced, it isn't in the report."

**On screen:** the source list with site names and retrieval timestamps, then
the real product page opening.

---

## 1:30–1:33 — The close

**Shot:** back to the landing page.

**On screen (text):**

> BuyWise — built on eve, AIsa and MiniMax.
> Every price, rating and quote is linked to the page it came from.

---

## Things to avoid in the recording

- **Do not show a percentage that ticks up.** There isn't one, and inventing
  one for the video would contradict the whole point.
- **Do not show a report for a run that failed.** If a run fails, that is
  honest and worth showing separately — but not as the demo.
- **Do not blur a source URL.** The URLs are the feature.
- **Do not narrate over the agent activity faster than it can be read.** Six
  agents in thirty seconds is the whole architecture; let the screen do it.
