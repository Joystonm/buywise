/**
 * The research API client.
 *
 * The eve agent runs beside this app and serves its routes under
 * `/eve/v1/research`. The browser talks to that path directly — every call
 * is server-side on the agent's side, so no key ever reaches the client.
 */

import type { ResearchReport } from "@buywise/schemas";

const API_ROOT = "/eve/v1/research";

export type RunStatus = "running" | "complete" | "failed";

export type RunSummary = {
  id: string;
  productUrl: string;
  canonicalName: string | null;
  retailer: string | null;
  verdict: string | null;
  confidence: number | null;
  status: RunStatus;
  startedAt: string | null;
  completedAt: string | null;
  durationMs: number | null;
  costUsd: number;
  /** Paid AIsa lookups the run made. */
  lookups: number;
  /** Credits AIsa reported for those lookups. */
  credits: number;
  sourceCount: number;
  error: string | null;
};

export type RunEvent = {
  id: number;
  ts: string;
  type: string;
  label: string | null;
  detail: string | null;
};

export type RunDetail = {
  run: RunSummary;
  events: RunEvent[];
  reportReady: boolean;
};

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_ROOT}${path}`, {
      ...init,
      cache: "no-store",
      headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    });
  } catch {
    throw new Error("Could not reach the research service. Is the agent running?");
  }

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `The request failed with status ${response.status}.`);
  }

  return (await response.json()) as T;
}

/** Start a research run. Returns as soon as the run is under way. */
export function startRun(productUrl: string): Promise<{ runId: string; status: string; productUrl: string }> {
  return request("/runs", {
    method: "POST",
    body: JSON.stringify({ productUrl }),
  });
}

/** The state of one run: its status and everything its agents have done so far. */
export function fetchRun(runId: string): Promise<RunDetail> {
  return request(`/runs/${encodeURIComponent(runId)}`);
}

/** The finished report. */
export function fetchReport(runId: string): Promise<ResearchReport> {
  return request(`/runs/${encodeURIComponent(runId)}/report`);
}

/** Every run, newest first. */
export async function fetchRuns(): Promise<RunSummary[]> {
  const payload = await request<{ runs: RunSummary[] }>("/runs");
  return payload.runs ?? [];
}

/** Forget a run. */
export function deleteRun(runId: string): Promise<{ removed: boolean }> {
  return request(`/runs/${encodeURIComponent(runId)}`, { method: "DELETE" });
}
