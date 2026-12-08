"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { SiteHeader } from "@/app/_components/site-header";
import { fetchRun, type RunDetail, type RunEvent } from "@/lib/api";
import { formatCost, formatDuration, formatRelativeTime, hostOf } from "@/lib/format";
import { cn } from "@/lib/utils";

const POLL_MS = 2_000;

type Stage = {
  agent: string;
  task: string;
};

const STAGES: Stage[] = [
  { agent: "Product Detective", task: "Identifying the exact product and variant" },
  { agent: "Price Hunter", task: "Comparing prices across retailers" },
  { agent: "Review Investigator", task: "Reading what owners report" },
  { agent: "Reality Checker", task: "Checking the claims against evidence" },
  { agent: "Alternative Finder", task: "Finding genuine alternatives" },
  { agent: "Decision Agent", task: "Turning the findings into a recommendation" },
];

type StageState = "waiting" | "working" | "done";

/**
 * The research workspace.
 *
 * Everything on this page is real: the agents listed are the agents that
 * are actually running, the activity is the actual list of tool calls, and
 * the source count is the number of pages the run has actually retrieved.
 * There is no progress bar, because there is no honest way to draw one.
 */
export default function ResearchWorkspacePage() {
  const params = useParams<{ runId: string }>();
  const runId = params?.runId ?? "";

  const [detail, setDetail] = useState<RunDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState<number>(() => Date.now());
  const feedRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!runId) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function poll() {
      try {
        const next = await fetchRun(runId);
        if (cancelled) return;
        setDetail(next);
        setError(null);
        if (next.run.status === "running") {
          timer = setTimeout(poll, POLL_MS);
        }
      } catch (caught) {
        if (cancelled) return;
        setError(caught instanceof Error ? caught.message : "The research service is unreachable.");
        timer = setTimeout(poll, POLL_MS * 2);
      }
    }

    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [runId]);

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(interval);
  }, []);

  const stages = useMemo(() => stageStates(detail?.events ?? []), [detail]);

  const elapsed =
    detail?.run.startedAt && detail.run.status === "running"
      ? Math.max(0, now - Date.parse(detail.run.startedAt))
      : detail?.run.durationMs ?? null;

  const finished = detail?.run.status === "complete";
  const failed = detail?.run.status === "failed";

  return (
    <>
      <SiteHeader />

      <main className="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-16">
        <p className="text-[13px] font-medium tracking-[0.14em] text-muted-foreground uppercase">
          {finished ? "Research complete" : failed ? "Research stopped" : "Researching"}
        </p>

        <h1 className="mt-4 font-display text-3xl leading-tight tracking-[-0.015em] sm:text-4xl">
          {detail?.run.canonicalName ?? (detail ? hostOf(detail.run.productUrl) : "Loading…")}
        </h1>

        {detail ? (
          <a
            href={detail.run.productUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="mt-2 inline-block truncate font-mono text-[13px] text-muted-foreground underline-offset-4 hover:underline"
          >
            {detail.run.productUrl}
          </a>
        ) : null}

        {/* Live counters */}
        <dl className="mt-8 grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-border bg-border">
          <Stat label="Elapsed" value={formatDuration(elapsed)} />
          <Stat label="Sources retrieved" value={String(detail?.run.sourceCount ?? 0)} />
          <Stat label="Spent" value={formatCost(detail?.run.costUsd ?? 0)} />
        </dl>

        {/* Stages */}
        <section className="mt-10">
          <h2 className="text-[13px] font-medium tracking-[0.14em] text-muted-foreground uppercase">
            Agents
          </h2>
          <ol className="mt-4 space-y-px">
            {STAGES.map((stage, index) => {
              const state = stages[stage.agent] ?? "waiting";
              return (
                <li key={stage.agent} className="flex items-start gap-3.5 py-3">
                  <StageMark state={state} index={index} />
                  <div className="min-w-0">
                    <p
                      className={cn(
                        "text-[15px] font-medium tracking-[-0.01em] transition-colors",
                        state === "waiting" ? "text-muted-foreground/60" : "text-foreground",
                      )}
                    >
                      {stage.agent}
                    </p>
                    <p className="mt-0.5 text-[13px] text-muted-foreground">{stage.task}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>

        {/* Activity */}
        <section className="mt-10">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="text-[13px] font-medium tracking-[0.14em] text-muted-foreground uppercase">
              Activity
            </h2>
            {detail ? (
              <span className="text-[13px] text-muted-foreground">
                {detail.events.length} event{detail.events.length === 1 ? "" : "s"}
              </span>
            ) : null}
          </div>

          <div
            ref={feedRef}
            className="mt-4 max-h-[26rem] overflow-y-auto rounded-xl border border-border bg-card"
          >
            {detail && detail.events.length > 0 ? (
              <ul className="divide-y divide-border">
                {detail.events.map((event) => (
                  <EventRow key={event.id} event={event} />
                ))}
              </ul>
            ) : (
              <p className="px-4 py-6 text-sm text-muted-foreground">
                {error ?? "Waiting for the first agent to report…"}
              </p>
            )}
          </div>
        </section>

        {/* Outcome */}
        {finished ? (
          <div className="animate-fade-up mt-10 rounded-xl border border-border bg-card p-5">
            <p className="text-sm text-muted-foreground">The report is ready.</p>
            <Link
              href={`/report/${runId}`}
              className="mt-4 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
            >
              Read the report
            </Link>
          </div>
        ) : null}

        {failed ? (
          <div className="mt-10 rounded-xl border border-border bg-card p-5">
            <p className="text-sm font-medium">This run did not finish.</p>
            <p className="mt-2 text-sm text-muted-foreground">
              {detail?.run.error ?? "The agent stopped before a report was produced."}
            </p>
            <Link
              href="/"
              className="mt-4 inline-block text-sm font-medium text-brand underline-offset-4 hover:underline"
            >
              Research another product
            </Link>
          </div>
        ) : null}

        {error && !finished && !failed ? (
          <p className="mt-8 text-sm text-destructive">{error}</p>
        ) : null}
      </main>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-card px-4 py-3">
      <dt className="text-[12px] text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-[15px] font-medium tabular-nums">{value}</dd>
    </div>
  );
}

function StageMark({ state, index }: { state: StageState; index: number }) {
  if (state === "done") {
    return (
      <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-verdict-buy/12 text-verdict-buy">
        <svg viewBox="0 0 12 12" className="size-3" aria-hidden>
          <path
            d="M2.5 6.2 4.8 8.5 9.5 3.8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    );
  }

  if (state === "working") {
    return (
      <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-brand/12 text-brand">
        <span className="animate-breathe size-1.5 rounded-full bg-brand" />
      </span>
    );
  }

  return (
    <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border border-border text-[10px] text-muted-foreground/70 tabular-nums">
      {index + 1}
    </span>
  );
}

function EventRow({ event }: { event: RunEvent }) {
  const isTool = event.type === "tool";

  return (
    <li className="flex items-start gap-3 px-4 py-2.5">
      <span
        aria-hidden
        className={cn(
          "mt-1.5 size-1.5 shrink-0 rounded-full",
          isTool ? "bg-muted-foreground/40" : "bg-brand/60",
        )}
      />
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] leading-snug">
          <span className="font-medium">{event.label ?? event.type}</span>
          {event.detail ? (
            <span className="text-muted-foreground"> — {event.detail}</span>
          ) : null}
        </p>
      </div>
      <time
        dateTime={event.ts}
        title={event.ts}
        className="mt-0.5 shrink-0 font-mono text-[11px] text-muted-foreground/70 tabular-nums"
      >
        {formatRelativeTime(event.ts).replace(" ago", "")}
      </time>
    </li>
  );
}

/**
 * Work out what each agent is doing, from the events they reported.
 *
 * An agent that has started but not finished is working; one that has
 * finished is done; the rest have not started.
 */
function stageStates(events: RunEvent[]): Record<string, StageState> {
  const states: Record<string, StageState> = {};

  for (const event of events) {
    if (event.type !== "agent" || !event.label) continue;

    const started = event.label.endsWith(" started");
    const finished = event.label.endsWith(" finished");
    if (!started && !finished) continue;

    const agent = event.label.replace(/ (started|finished)$/, "");
    states[agent] = finished ? "done" : "working";
  }

  return states;
}
