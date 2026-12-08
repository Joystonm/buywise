"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { SiteHeader } from "@/app/_components/site-header";
import { VerdictBadge } from "@/app/_components/verdict-badge";
import { deleteRun, fetchRuns, type RunSummary } from "@/lib/api";
import { formatCost, formatDuration, formatRelativeTime, hostOf } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Research history.
 *
 * Every run the database knows about, newest first. Runs that failed are
 * listed too — a run that stopped is part of the record, and hiding it would
 * make the tool look more reliable than it is.
 */
export default function HistoryPage() {
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await fetchRuns();
      setRuns(next);
      setError(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The history could not be loaded.");
      setRuns([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function remove(runId: string) {
    setRemoving(runId);
    try {
      await deleteRun(runId);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The run could not be removed.");
    } finally {
      setRemoving(null);
    }
  }

  return (
    <>
      <SiteHeader />

      <main className="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
        <p className="text-[13px] font-medium tracking-[0.14em] text-muted-foreground uppercase">
          History
        </p>
        <h1 className="mt-4 font-display text-3xl leading-tight tracking-[-0.015em] sm:text-4xl">
          Everything you have researched
        </h1>

        <div className="mt-8 flex items-center justify-between gap-4 border-b border-border pb-3">
          <span className="text-[13px] text-muted-foreground">
            {runs === null
              ? "Loading…"
              : `${runs.length} run${runs.length === 1 ? "" : "s"}`}
          </span>
          <button
            type="button"
            onClick={() => void load()}
            className="text-[13px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            Refresh
          </button>
        </div>

        {error ? (
          <p className="mt-6 text-sm text-destructive">{error}</p>
        ) : null}

        {runs !== null && runs.length === 0 ? (
          <p className="mt-8 text-[15px] text-muted-foreground">
            Nothing yet.{" "}
            <Link href="/" className="text-brand underline-offset-4 hover:underline">
              Research a product
            </Link>{" "}
            and it will show up here.
          </p>
        ) : null}

        {runs && runs.length > 0 ? (
          <ul className="divide-y divide-border">
            {runs.map((run) => (
              <li key={run.id} className="py-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <Link
                      href={run.status === "complete" ? `/report/${run.id}` : `/research/${run.id}`}
                      className="text-[15px] font-medium tracking-[-0.01em] underline-offset-4 hover:underline"
                    >
                      {run.canonicalName ?? hostOf(run.productUrl)}
                    </Link>

                    <p className="mt-1 truncate font-mono text-[12.5px] text-muted-foreground">
                      {run.productUrl}
                    </p>

                    <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-muted-foreground">
                      <span>{formatRelativeTime(run.startedAt)}</span>
                      <span aria-hidden>·</span>
                      <span>{run.sourceCount} sources</span>
                      {run.durationMs !== null ? (
                        <>
                          <span aria-hidden>·</span>
                          <span>{formatDuration(run.durationMs)}</span>
                        </>
                      ) : null}
                      {run.lookups > 0 ? (
                        <>
                          <span aria-hidden>·</span>
                          <span>{run.lookups} paid lookups</span>
                        </>
                      ) : null}
                      {run.costUsd > 0 ? (
                        <>
                          <span aria-hidden>·</span>
                          <span>{formatCost(run.costUsd)}</span>
                        </>
                      ) : null}
                    </p>

                    {run.error ? (
                      <p className="mt-2 text-[13px] leading-relaxed text-destructive">{run.error}</p>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-2">
                    {run.status === "running" ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-brand/10 px-2.5 py-0.5 text-xs font-medium text-brand">
                        <span className="animate-breathe size-1.5 rounded-full bg-brand" />
                        Running
                      </span>
                    ) : run.verdict ? (
                      <VerdictBadge verdict={run.verdict} />
                    ) : (
                      <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs text-muted-foreground">
                        Failed
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => void remove(run.id)}
                      disabled={removing === run.id}
                      className={cn(
                        "text-[12px] text-muted-foreground underline-offset-4 hover:text-destructive hover:underline",
                        removing === run.id && "opacity-50",
                      )}
                    >
                      {removing === run.id ? "Removing…" : "Remove"}
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : null}
      </main>
    </>
  );
}
