"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { SiteHeader } from "@/app/_components/site-header";
import { fetchReport } from "@/lib/api";

import type { ResearchReport } from "@buywise/schemas";

import { ReportView } from "../report-view";

/**
 * The research report.
 *
 * Every number, price, rating and quotation on this page came from a source
 * in the ledger at the bottom of the report. Sections that could not be
 * researched say so instead of being quietly omitted — a missing section and
 * an empty section mean different things to a reader deciding whether to buy.
 *
 * This file owns the request; `report-view.tsx` owns the document.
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

  return (
    <>
      <SiteHeader />
      <ReportView report={report} runId={runId} />
    </>
  );
}
