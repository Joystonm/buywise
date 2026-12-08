import Link from "next/link";

import { ResearchForm } from "@/app/_components/research-form";
import { SiteHeader } from "@/app/_components/site-header";

const STEPS = [
  {
    name: "Product Detective",
    detail:
      "Reads the page you linked and pins down the exact product and variant — the storage size, the colour, the model number. Similar products are not treated as the same product.",
  },
  {
    name: "Price Hunter",
    detail:
      "Finds the product at other retailers and checks every listing against the variant, so a 512GB model is never priced against a 256GB one. Verified prices are marked separately from estimates.",
  },
  {
    name: "Review Investigator",
    detail:
      "Reads owner reviews, forum threads and video reviews, then groups what people actually say into recurring themes — with the frequency, the sources, and the difference between a complaint one owner made and one five owners made.",
  },
  {
    name: "Reality Checker",
    detail:
      "Checks the marketing claims against independent tests and documentation. Different test conditions are not treated as contradictions, and a review is never labelled fake on its own.",
  },
  {
    name: "Alternative Finder",
    detail:
      "Looks for products that genuinely solve the same job for the same buyer, prices them, and says what you give up by choosing one instead.",
  },
  {
    name: "Decision Agent",
    detail:
      "Reads the other five and gives one verdict — buy, buy with caution, wait, skip, or not enough evidence — with the reasoning, the risks, and what it could not establish.",
  },
];

const RULES = [
  {
    title: "Every claim carries its source",
    detail:
      "Prices, ratings, quotes and specifications link back to the page they came from, with the time it was retrieved. Nothing is cited that no tool actually returned.",
  },
  {
    title: "Absence is stated, not filled in",
    detail:
      "If a retailer could not be priced or a claim could not be checked, the report says so and names the gap. A missing fact is never replaced by a plausible one.",
  },
  {
    title: "Verified is not the same as estimated",
    detail:
      "A price read from a retailer page is verified. A price inferred from a listing or a snippet is estimated, and says so.",
  },
  {
    title: "Disagreement is shown, not averaged away",
    detail:
      "When two sources conflict, the report states both and explains the conditions. It does not split the difference to look tidy.",
  },
];

export default function LandingPage() {
  return (
    <>
      <SiteHeader />

      <main>
        {/* Hero */}
        <section className="mx-auto max-w-6xl px-5 pt-16 pb-20 sm:px-8 sm:pt-24 sm:pb-28">
          <div className="max-w-3xl">
            <p className="animate-fade-in text-[13px] font-medium tracking-[0.14em] text-muted-foreground uppercase">
              Product research, with receipts
            </p>

            <h1 className="animate-fade-up mt-5 font-display text-[2.6rem] leading-[1.06] font-normal tracking-[-0.02em] text-balance sm:text-[4rem]">
              Know what to buy,
              <br />
              and know why.
            </h1>

            <p
              className="animate-fade-up mt-6 max-w-xl text-[17px] leading-relaxed text-muted-foreground"
              style={{ animationDelay: "80ms" }}
            >
              Paste a product link. BuyWise investigates it across the web — what it costs
              elsewhere, what owners actually report, whether the claims hold up — and tells you
              whether to buy, with every fact linked to the source it came from.
            </p>

            <div
              className="animate-fade-up mt-9 max-w-2xl"
              style={{ animationDelay: "160ms" }}
            >
              <ResearchForm />
            </div>
          </div>
        </section>

        {/* What happens */}
        <section className="border-y border-border bg-sunken">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
            <div className="max-w-2xl">
              <h2 className="font-display text-2xl tracking-[-0.015em] sm:text-[28px]">
                What happens when you paste a link
              </h2>
              <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">
                Six agents, each with one job. You watch them work — the pages they read, the
                searches they run — while the research runs.
              </p>
            </div>

            <ol className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
              {STEPS.map((step, index) => (
                <li key={step.name} className="border-t border-border pt-5">
                  <div className="flex items-baseline gap-3">
                    <span className="font-mono text-xs text-muted-foreground/70">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <h3 className="text-[15px] font-medium tracking-[-0.01em]">{step.name}</h3>
                  </div>
                  <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">{step.detail}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Honesty rules */}
        <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-20">
          <div className="max-w-2xl">
            <h2 className="font-display text-2xl tracking-[-0.015em] sm:text-[28px]">
              How BuyWise keeps itself honest
            </h2>
            <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">
              A buying recommendation is only worth reading if the evidence behind it is real. Four
              rules hold, every run.
            </p>
          </div>

          <div className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2">
            {RULES.map((rule) => (
              <div key={rule.title}>
                <h3 className="text-[15px] font-medium tracking-[-0.01em]">{rule.title}</h3>
                <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">{rule.detail}</p>
              </div>
            ))}
          </div>

          <div className="mt-12">
            <Link
              href="/history"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-brand underline-offset-4 hover:underline"
            >
              See your research history
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-5 py-8 text-[13px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <p>BuyWise — built on eve, AIsa and MiniMax.</p>
          <p>
            Every price, rating and quote is linked to the page it came from. Nothing is generated
            from memory.
          </p>
        </div>
      </footer>
    </>
  );
}
