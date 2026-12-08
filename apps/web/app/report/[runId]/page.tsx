"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { SiteHeader } from "@/app/_components/site-header";
import { VerdictBadge } from "@/app/_components/verdict-badge";
import { fetchReport } from "@/lib/api";
import {
  formatConfidence,
  formatPrice,
  formatRelativeTime,
  formatTimestamp,
  hostOf,
} from "@/lib/format";
import { verdictTone } from "@/lib/verdicts";
import { cn } from "@/lib/utils";

import type { ResearchReport } from "@buywise/schemas";

/**
 * The research report.
 *
 * Every number, price, rating and quotation on this page came from a source
 * in the ledger at the bottom of the report. Sections that could not be
 * researched say so instead of being quietly omitted — a missing section and
 * an empty section mean different things to a reader deciding whether to buy.
 */
export default function ReportPage() {
  const params = useParams<{ runId: string }>();
  const runId = params?.runId ?? "";

  const [report, setReport] = useState<ResearchReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!runId) return;

    let cancelled = false;

    async function load() {
      try {
        const next = await fetchReport(runId);
        if (!cancelled) {
          setReport(next);
          setError(null);
        }
      } catch (caught) {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : "The report could not be loaded.");
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [runId]);

  const sourceIndex = useMemo(() => {
    const index = new Map<string, { title: string; site: string; url: string }>();
    for (const source of report?.sources ?? []) {
      index.set(source.id, { title: source.title, site: source.site, url: source.url });
    }
    return index;
  }, [report]);

  if (error) {
    return (
      <>
        <SiteHeader />
        <main className="mx-auto max-w-2xl px-5 py-20 text-center sm:px-8">
          <h1 className="font-display text-2xl">No report yet</h1>
          <p className="mt-3 text-[15px] text-muted-foreground">{error}</p>
          <Link
            href={`/research/${runId}`}
            className="mt-6 inline-block text-sm font-medium text-brand underline-offset-4 hover:underline"
          >
            Back to the workspace
          </Link>
        </main>
      </>
    );
  }

  if (!report) {
    return (
      <>
        <SiteHeader />
        <main className="mx-auto max-w-2xl px-5 py-20 text-center sm:px-8">
          <p className="animate-breathe text-sm text-muted-foreground">Loading the report…</p>
        </main>
      </>
    );
  }

  const { identity, prices, reviews, reality, alternatives, decision } = report;
  const tone = verdictTone(decision.verdict);

  return (
    <>
      <SiteHeader />

      <main className="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
        {/* ---------------------------------------------------------------- */}
        {/* Verdict                                                          */}
        {/* ---------------------------------------------------------------- */}
        <header className="animate-fade-up">
          <div className="flex flex-wrap items-center gap-3">
            <VerdictBadge verdict={decision.verdict} size="large" />
            <span className="text-[13px] text-muted-foreground">
              {formatConfidence(decision.confidence)} confidence
            </span>
          </div>

          <h1 className="mt-5 font-display text-3xl leading-tight tracking-[-0.015em] sm:text-[2.6rem]">
            {decision.headline}
          </h1>

          {identity.canonicalName ? (
            <p className="mt-3 text-[15px] text-muted-foreground">{identity.canonicalName}</p>
          ) : null}

          <p className="mt-6 text-[17px] leading-relaxed">{decision.summary}</p>

          <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-muted-foreground">
            <a
              href={report.productUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="font-mono underline-offset-4 hover:underline"
            >
              {hostOf(report.productUrl)}
            </a>
            <span aria-hidden>·</span>
            <span>{report.sources.length} sources</span>
            <span aria-hidden>·</span>
            <span title={formatTimestamp(report.completedAt)}>
              Checked {formatRelativeTime(report.completedAt)}
            </span>
          </div>

          <p className={cn("mt-5 text-[14px]", tone.accent)}>{tone.meaning}</p>
        </header>

        {/* ---------------------------------------------------------------- */}
        {/* Identity                                                         */}
        {/* ---------------------------------------------------------------- */}
        <Section title="What this product is" id="identity">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            <Field label="Brand" value={identity.brand} />
            <Field label="Model" value={identity.model} />
            <Field label="Category" value={identity.category} />
            <Field label="Match confidence" value={formatConfidence(identity.matchConfidence)} />
          </div>

          {identity.summary ? (
            <p className="mt-5 text-[15px] leading-relaxed text-muted-foreground">
              {identity.summary}
            </p>
          ) : null}

          {identity.variant ? (
            <div className="mt-5 rounded-lg border border-border bg-sunken px-4 py-3">
              <p className="text-[13px] font-medium">
                Variant: {identity.variant.label}{" "}
                <span className="font-normal text-muted-foreground">
                  {identity.variant.confirmed
                    ? "— confirmed from the source"
                    : "— not confirmed"}
                </span>
              </p>
              {identity.variant.distinguishingAttributes.length > 0 ? (
                <p className="mt-1.5 text-[13px] text-muted-foreground">
                  {identity.variant.distinguishingAttributes.join(" · ")}
                </p>
              ) : null}
            </div>
          ) : null}

          {identity.matchNotes ? (
            <p className="mt-5 text-[14px] leading-relaxed text-muted-foreground">
              {identity.matchNotes}
            </p>
          ) : null}

          {identity.specs.length > 0 ? (
            <dl className="mt-6 grid gap-x-8 gap-y-3 sm:grid-cols-2">
              {identity.specs.map((spec, index) => (
                <div key={`${spec.label}-${index}`} className="flex justify-between gap-4 border-b border-border pb-2">
                  <dt className="text-[13px] text-muted-foreground">{spec.label}</dt>
                  <dd className="text-right text-[13px] font-medium">{spec.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}

          {identity.unresolved.length > 0 ? (
            <NotEstablished items={identity.unresolved} />
          ) : null}
        </Section>

        {/* ---------------------------------------------------------------- */}
        {/* Prices                                                          */}
        {/* ---------------------------------------------------------------- */}
        <Section title="Where it costs the least" id="prices">
          {prices.offers.length === 0 ? (
            <Empty
              reason={
                prices.notes[0] ??
                "No retailer listing for this exact variant could be reached and priced."
              }
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[34rem] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-[12px] text-muted-foreground">
                      <th className="py-2 pr-4 font-medium">Retailer</th>
                      <th className="py-2 pr-4 font-medium">Price</th>
                      <th className="py-2 pr-4 font-medium">Status</th>
                      <th className="py-2 pr-4 font-medium">Match</th>
                      <th className="py-2 font-medium">Checked</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {prices.offers.map((offer, index) => (
                      <tr key={`${offer.url}-${index}`}>
                        <td className="py-3 pr-4">
                          <a
                            href={offer.url}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="font-medium underline-offset-4 hover:underline"
                          >
                            {offer.retailer || hostOf(offer.url)}
                          </a>
                          {offer.condition ? (
                            <span className="ml-2 text-[12px] text-muted-foreground">
                              {offer.condition}
                            </span>
                          ) : null}
                        </td>
                        <td className="py-3 pr-4 font-medium tabular-nums">
                          {formatPrice(offer.price, offer.currency)}
                          {!offer.verified ? (
                            <span className="ml-2 text-[12px] font-normal text-muted-foreground">
                              estimated
                            </span>
                          ) : null}
                        </td>
                        <td className="py-3 pr-4">
                          <Availability value={offer.availability} />
                        </td>
                        <td className="py-3 pr-4 tabular-nums">{formatConfidence(offer.matchConfidence)}</td>
                        <td className="py-3 text-[13px] text-muted-foreground">
                          <span title={formatTimestamp(offer.lastChecked)}>
                            {formatRelativeTime(offer.lastChecked)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="mt-4 text-[13px] text-muted-foreground">
                {prices.comparableOfferCount} of {prices.offers.length} listings matched the variant
                closely enough to compare.
                {prices.priceRangeIsMeaningful
                  ? ""
                  : " The price range is not meaningful, because the listings are not comparable."}
              </p>

              {prices.notes.map((note, index) => (
                <p key={index} className="mt-2 text-[13px] text-muted-foreground">
                  {note}
                </p>
              ))}

              {prices.missing.length > 0 ? (
                <NotEstablished
                  title="Retailers we could not price"
                  items={prices.missing}
                />
              ) : null}
            </>
          )}
        </Section>

        {/* ---------------------------------------------------------------- */}
        {/* Owner experience                                                */}
        {/* ---------------------------------------------------------------- */}
        <Section title="What owners report" id="reviews">
          {reviews.themes.length === 0 ? (
            <Empty
              reason={
                reviews.notes[0] ??
                "No owner feedback could be retrieved for this product."
              }
            />
          ) : (
            <>
              {reviews.averageRating !== null ? (
                <p className="text-[15px]">
                  <span className="font-medium">
                    {reviews.averageRating.toFixed(1)} out of 5
                  </span>
                  {reviews.ratingCount !== null ? (
                    <span className="text-muted-foreground">
                      {" "}
                      across {reviews.ratingCount.toLocaleString("en-US")} ratings
                    </span>
                  ) : null}
                </p>
              ) : null}

              <ul className="mt-6 space-y-6">
                {reviews.themes.map((theme, index) => (
                  <li key={`${theme.theme}-${index}`} className="border-l-2 border-border pl-4">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      <h3 className="text-[15px] font-medium">{theme.theme}</h3>
                      <Sentiment value={theme.sentiment} />
                      <span className="text-[12px] text-muted-foreground">
                        {theme.mentionCount} mention{theme.mentionCount === 1 ? "" : "s"} across{" "}
                        {theme.sourceCount} source{theme.sourceCount === 1 ? "" : "s"}
                      </span>
                      {theme.isRecurring ? (
                        <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-medium text-brand">
                          recurring
                        </span>
                      ) : theme.isIsolated ? (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                          isolated
                        </span>
                      ) : null}
                    </div>

                    <p className="mt-2 text-[14px] leading-relaxed text-muted-foreground">
                      {theme.summary}
                    </p>

                    {theme.evidence.length > 0 ? (
                      <ul className="mt-3 space-y-2">
                        {theme.evidence.slice(0, 3).map((item, itemIndex) => (
                          <li key={itemIndex} className="text-[13.5px] leading-relaxed">
                            <span className="text-foreground">“{item.quote}”</span>{" "}
                            <Cite sourceId={item.sourceId} index={sourceIndex} />
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                ))}
              </ul>

              {reviews.coverageGaps.length > 0 ? (
                <NotEstablished
                  title="What the reviews do not cover"
                  items={reviews.coverageGaps}
                />
              ) : null}

              {reviews.notes.map((note, index) => (
                <p key={index} className="mt-3 text-[13px] text-muted-foreground">
                  {note}
                </p>
              ))}
            </>
          )}
        </Section>

        {/* ---------------------------------------------------------------- */}
        {/* Claims                                                          */}
        {/* ---------------------------------------------------------------- */}
        <Section title="Do the claims hold up" id="claims">
          {reality.claims.length === 0 ? (
            <Empty
              reason={
                reality.uncheckableClaims[0] ??
                "No checkable claim could be tested against an independent source."
              }
            />
          ) : (
            <ul className="space-y-6">
              {reality.claims.map((claim, index) => (
                <li key={index}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <h3 className="text-[15px] font-medium">{claim.claim}</h3>
                    <ClaimVerdict value={claim.verdict} />
                    <span className="text-[12px] text-muted-foreground">
                      {formatConfidence(claim.confidence)} confidence
                    </span>
                  </div>

                  <p className="mt-2 text-[14px] leading-relaxed text-muted-foreground">
                    {claim.reasoning}
                  </p>

                  {claim.evidence.map((item, itemIndex) => (
                    <p key={itemIndex} className="mt-2 text-[13.5px] leading-relaxed">
                      <span className="text-foreground">{item.statement}</span>
                      {item.conditions ? (
                        <span className="text-muted-foreground"> — {item.conditions}</span>
                      ) : null}{" "}
                      <Cite sourceId={item.sourceIds[0]} index={sourceIndex} />
                    </p>
                  ))}

                  {claim.caveat ? (
                    <p className="mt-2 text-[13px] text-muted-foreground">
                      Caveat: {claim.caveat}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}

          {reality.conflicts.length > 0 ? (
            <div className="mt-6 rounded-lg border border-border bg-sunken px-4 py-3">
              <h3 className="text-[13px] font-medium">Conflicting findings</h3>
              <ul className="mt-2 space-y-1.5">
                {reality.conflicts.map((conflict, index) => (
                  <li key={index} className="text-[13.5px] leading-relaxed text-muted-foreground">
                    {conflict}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {reality.uncheckableClaims.length > 0 ? (
            <NotEstablished
              title="Claims we could not check"
              items={reality.uncheckableClaims}
            />
          ) : null}
        </Section>

        {/* ---------------------------------------------------------------- */}
        {/* Alternatives                                                    */}
        {/* ---------------------------------------------------------------- */}
        <Section title="Genuine alternatives" id="alternatives">
          {alternatives.alternatives.length === 0 ? (
            <Empty
              reason={
                alternatives.notes[0] ??
                "No alternative that truly competes with this product could be verified."
              }
            />
          ) : (
            <ul className="space-y-4">
              {alternatives.alternatives.map((alternative, index) => (
                <li key={`${alternative.url}-${index}`} className="rounded-xl border border-border bg-card p-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <a
                      href={alternative.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="text-[15px] font-medium underline-offset-4 hover:underline"
                    >
                      {alternative.name}
                    </a>
                    <span className="text-[15px] font-medium tabular-nums">
                      {formatPrice(alternative.price, alternative.currency)}
                      {alternative.retailer ? (
                        <span className="ml-2 text-[12px] font-normal text-muted-foreground">
                          {alternative.retailer}
                        </span>
                      ) : null}
                    </span>
                  </div>

                  <p className="mt-2 text-[14px] leading-relaxed text-muted-foreground">
                    {alternative.reason}
                  </p>

                  {alternative.tradeoff ? (
                    <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted-foreground">
                      You give up: {alternative.tradeoff}
                    </p>
                  ) : null}

                  <p className="mt-2 text-[12px] text-muted-foreground">
                    {formatConfidence(alternative.matchConfidence)} that this competes with the same buyer
                  </p>
                </li>
              ))}
            </ul>
          )}

          {alternatives.notes.map((note, index) => (
            <p key={index} className="mt-3 text-[13px] text-muted-foreground">
              {note}
            </p>
          ))}
        </Section>

        {/* ---------------------------------------------------------------- */}
        {/* Recommendation                                                  */}
        {/* ---------------------------------------------------------------- */}
        <Section title="What to do" id="recommendation">
          <p className="text-[16px] leading-relaxed">{decision.recommendation}</p>

          <div className="mt-6 grid gap-6 sm:grid-cols-2">
            <ListBlock title="In favour" items={decision.pros} tone="buy" />
            <ListBlock title="Against" items={decision.cons} tone="skip" />
          </div>

          {decision.keyRisks.length > 0 ? (
            <div className="mt-6">
              <h3 className="text-[13px] font-medium tracking-[0.14em] text-muted-foreground uppercase">
                Risks
              </h3>
              <ul className="mt-2 space-y-1.5">
                {decision.keyRisks.map((risk, index) => (
                  <li key={index} className="flex gap-2.5 text-[14px] leading-relaxed">
                    <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-muted-foreground/50" />
                    {risk}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {decision.priceVerdict ? (
            <div className="mt-6">
              <h3 className="text-[13px] font-medium tracking-[0.14em] text-muted-foreground uppercase">
                On price
              </h3>
              <p className="mt-2 text-[14px] leading-relaxed">{decision.priceVerdict}</p>
            </div>
          ) : null}

          {decision.gaps.length > 0 ? (
            <NotEstablished title="What we could not establish" items={decision.gaps} />
          ) : null}
        </Section>

        {/* ---------------------------------------------------------------- */}
        {/* Sources                                                          */}
        {/* ---------------------------------------------------------------- */}
        <Section title="Sources" id="sources">
          {report.sources.length === 0 ? (
            <Empty reason="No source could be retrieved for this run." />
          ) : (
            <ol className="divide-y divide-border border-y border-border">
              {report.sources.map((source, index) => (
                <li key={source.id} className="flex gap-4 py-3">
                  <span className="w-8 shrink-0 pt-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <div className="min-w-0 flex-1">
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="text-[14px] font-medium underline-offset-4 hover:underline"
                    >
                      {source.title || source.url}
                    </a>
                    <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                      {source.site} · {source.kind}
                      {source.rating !== undefined && source.rating !== null
                        ? ` · rated ${source.rating}`
                        : ""}
                      {source.reviewCount !== undefined && source.reviewCount !== null
                        ? ` (${source.reviewCount} reviews)`
                        : ""}
                    </p>
                  </div>
                  <time
                    dateTime={source.retrievedAt}
                    title={formatTimestamp(source.retrievedAt)}
                    className="shrink-0 pt-1 text-right font-mono text-[11px] text-muted-foreground tabular-nums"
                  >
                    {formatRelativeTime(source.retrievedAt)}
                  </time>
                </li>
              ))}
            </ol>
          )}

          <p className="mt-5 text-[13px] text-muted-foreground">
            Research cost {report.costUsd.toFixed(2)} USD · completed{" "}
            {formatTimestamp(report.completedAt)}
          </p>
        </Section>

        <div className="mt-14 flex flex-wrap gap-x-6 gap-y-2 text-[13px]">
          <Link href={`/research/${runId}`} className="text-brand underline-offset-4 hover:underline">
            See the research activity
          </Link>
          <Link href="/" className="text-muted-foreground underline-offset-4 hover:underline">
            Research another product
          </Link>
        </div>
      </main>
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Pieces                                                                       */
/* -------------------------------------------------------------------------- */

function Section({
  title,
  id,
  children,
}: {
  title: string;
  id: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="animate-fade-up mt-14 scroll-mt-24 border-t border-border pt-8">
      <h2 className="font-display text-[1.6rem] leading-tight tracking-[-0.01em]">{title}</h2>
      <div className="mt-5">{children}</div>
    </section>
  );
}

function Field({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <span className="text-muted-foreground">{label}: </span>
      <span className="font-medium">{value ?? "not established"}</span>
    </div>
  );
}

function Availability({ value }: { value: string }) {
  const map: Record<string, { label: string; className: string }> = {
    in_stock: { label: "In stock", className: "text-verdict-buy" },
    out_of_stock: { label: "Out of stock", className: "text-verdict-skip" },
    unknown: { label: "Unknown", className: "text-muted-foreground" },
  };
  const entry = map[value] ?? map.unknown;

  return <span className={cn("text-[13px] font-medium", entry.className)}>{entry.label}</span>;
}

function Sentiment({ value }: { value: string }) {
  const map: Record<string, string> = {
    positive: "text-verdict-buy",
    negative: "text-verdict-skip",
    mixed: "text-verdict-caution",
    neutral: "text-muted-foreground",
  };

  return (
    <span className={cn("text-[12px] font-medium capitalize", map[value] ?? map.neutral)}>
      {value}
    </span>
  );
}

function ClaimVerdict({ value }: { value: string }) {
  const map: Record<string, { label: string; className: string }> = {
    verified: { label: "Verified", className: "text-verdict-buy" },
    partially_verified: { label: "Partly verified", className: "text-verdict-caution" },
    unverified: { label: "Unverified", className: "text-verdict-wait" },
    contradicted: { label: "Contradicted", className: "text-verdict-skip" },
    context_dependent: { label: "Context dependent", className: "text-muted-foreground" },
  };
  const entry = map[value] ?? map.unverified;

  return (
    <span className={cn("rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium", entry.className)}>
      {entry.label}
    </span>
  );
}

function ListBlock({
  title,
  items,
  tone,
}: {
  title: string;
  items: string[];
  tone: "buy" | "skip";
}) {
  if (items.length === 0) return null;

  return (
    <div>
      <h3
        className={cn(
          "text-[13px] font-medium tracking-[0.14em] uppercase",
          tone === "buy" ? "text-verdict-buy" : "text-verdict-skip",
        )}
      >
        {title}
      </h3>
      <ul className="mt-2 space-y-1.5">
        {items.map((item, index) => (
          <li key={index} className="flex gap-2.5 text-[14px] leading-relaxed">
            <span
              aria-hidden
              className={cn(
                "mt-2 size-1 shrink-0 rounded-full",
                tone === "buy" ? "bg-verdict-buy/60" : "bg-verdict-skip/60",
              )}
            />
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A citation marker that links to the source it came from. */
function Cite({
  sourceId,
  index,
}: {
  sourceId: string | undefined;
  index: Map<string, { title: string; site: string; url: string }>;
}) {
  if (!sourceId) return null;
  const source = index.get(sourceId);
  if (!source) return null;

  return (
    <a
      href={source.url}
      target="_blank"
      rel="noreferrer noopener"
      title={`${source.site} — ${source.title}`}
      className="font-mono text-[12px] text-brand underline-offset-4 hover:underline"
    >
      {sourceId}
    </a>
  );
}

/** An honest empty state: the section says why it is empty. */
function Empty({ reason }: { reason: string }) {
  return (
    <p className="rounded-xl border border-dashed border-border px-4 py-5 text-[14px] leading-relaxed text-muted-foreground">
      {reason}
    </p>
  );
}

/** Things the research could not establish — shown, never hidden. */
function NotEstablished({ title = "Not established", items }: { title?: string; items: string[] }) {
  if (items.length === 0) return null;

  return (
    <div className="mt-6 rounded-xl border border-border bg-sunken px-4 py-3">
      <h3 className="text-[13px] font-medium">{title}</h3>
      <ul className="mt-2 space-y-1.5">
        {items.map((item, index) => (
          <li key={index} className="flex gap-2.5 text-[13.5px] leading-relaxed text-muted-foreground">
            <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-muted-foreground/40" />
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}
