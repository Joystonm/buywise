"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { SiteHeader } from "@/app/_components/site-header";
import { fetchRun, type RunDetail } from "@/lib/api";

import { ResearchView } from "../research-view";

const POLL_MS = 2_000;

/**
 * The research workspace.
 *
 * This file owns the polling; `research-view.tsx` owns the document.
 */
export default function ResearchWorkspacePage() {
  const params = useParams<{ runId: string }>();
  const runId = params?.runId ?? "";

  const [detail, setDetail] = useState<RunDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState<number>(() => Date.now());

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

  return (
    <>
      <SiteHeader />
      <ResearchView detail={detail} runId={runId} error={error} now={now} />
    </>
  );
}
