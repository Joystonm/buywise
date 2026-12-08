# X launch post

Ready to publish. The repository link and the short video go in where the
placeholders are.

---

## Main post

> Built **BuyWise** for the eve Builder Challenge.
>
> Paste a product link. Six agents investigate it: what it costs at other
> retailers, what owners actually report, whether the claims survive
> independent testing, what the alternatives cost — and then whether to buy.
>
> The part I'm most proud of isn't the agents. It's that the app can't
> fabricate a price.
>
> Every source is minted by the tool that fetched it. Agents can only cite
> ids that exist. Citations that don't resolve are dropped and counted. URLs
> in the prose that no tool returned are stripped. A price whose page can't
> be named is removed from the report, and the cheapest price is recomputed
> from what's left.
>
> If the research can't find something, the report says so and names the gap.
> An empty section with a reason beats a plausible-looking number.
>
> Built with @eve, @aisaone and @MiniMax_AI.
>
> Code, architecture notes and the demo script are in the repo 👇
>
> [REPO LINK] [VIDEO LINK]

---

## First reply

> A few things I decided not to do:
>
> • No chat box. It's a research tool, not a chatbot — you paste a link, you read a report.
> • No fake progress percentages. The workspace shows the pages that were actually read and the searches that were actually run.
> • No scraping of my own. All retrieval goes through @aisaone's documented APIs.
> • No second database. node:sqlite, one file.
>
> The research agents are parallel where they can be and sequential where they must be — the Product Detective establishes the exact variant first, so nobody prices a 512GB model against a 256GB one.

---

## Follow-up posts (optional, one per day)

**Day 1 — the evidence system**

> The anti-fabrication mechanism, in one picture:
>
> tool call → writes to the source catalogue → gets back an id like `s7`
> agent output cites `s7`
> orchestrator validates every cited id before saving
>
> A hallucinated citation resolves to nothing and gets dropped. It can't survive validation, because ids are only ever minted by a real tool response.

**Day 2 — parsing matters more than it looks**

> One of the bugs I hit building BuyWise is worth sharing: eBay sends shipping cost as a *phrase*.
>
> `"Free delivery in 2-4 days"`
>
> The naive parser reads the `2`. That's a $2 shipping cost that never existed, and it quietly corrupts the price comparison.
>
> The rule I ended up with: only read a number out of a price field when it's unambiguous, and otherwise leave it unknown. An absent price is fine. A wrong price isn't.

**Day 3 — the schema of a research agent**

> Each of BuyWise's six agents has:
>
> • one job
> • 2–5 tools
> • a zod schema its output has to match
> • an instruction file that says what it must never do
>
> The Decision Agent has no tools at all. It reasons over the other five agents' structured findings. Giving it retrieval tools would let it go find a different story instead of adjudicating the one it was given.

---

## Hashtags

`#eve` `#evechallenge` `#AI` `#buildinpublic`

Use sparingly — the post reads better without a wall of them. `#eve` and
`#evechallenge` are the ones that matter for discovery.

---

## Check before posting

- [ ] The repository is **public** and the README renders correctly on GitHub.
- [ ] The demo video shows a **real completed run**, not a mock.
- [ ] Every screenshot in the README comes from a real run.
- [ ] `.env.example` contains **placeholders only** — check with `git grep -i "sk-\|api_key.*=" .env.example`.
- [ ] No secret appears anywhere in the history:
      `git log -p | grep -iE "aisa_[a-z0-9]{20}|sk-[a-zA-Z0-9]{20}"`
- [ ] The README's "What is not done yet" section is accurate — if the full
      run has been completed by then, update it before publishing.
