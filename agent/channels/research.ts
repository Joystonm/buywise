/**
 * The research API.
 *
 * The web app never talks to the agents itself. It posts a product link here,
 * this channel starts an eve session, and the root agent's `research-product`
 * workflow tool does the work. This file is the seam between the two, and it
 * owns everything the browser must not be trusted with: URL validation, rate
 * limiting, run bookkeeping and the run's lifecycle.
 *
 * A run id *is* an eve session id. The session is created first, without
 * running a turn, so the run exists in the database before any agent can
 * report progress against it — there is no window in which an agent's first
 * event refers to a run that does not exist yet.
 */

import { defineChannel, DELETE, GET, POST } from "eve/channels";
import type { Delivery } from "eve/sessions";

import {
  deleteRun,
  failRun,
  getReport,
  getRun,
  listEvents,
  listRuns,
  recordEvent,
  startRun,
  type RunSummary,
} from "../../lib/db.js";
import { env } from "../../lib/env.js";
import { checkRateLimit } from "../../lib/rate-limit.js";
import { spentByRun } from "../../lib/spend.js";
import { validateProductUrl } from "../../lib/url-guard.js";

/** How many research runs may be in flight at once. */
const MAX_CONCURRENT_RUNS = 3;

/** A run that has been "running" longer than this is treated as abandoned. */
const STALE_AFTER_MS = 30 * 60 * 1000;

export default defineChannel({
  routes: [
    /* ---------------------------------------------------------------- */
    /* Start a research run                                            */
    /* ---------------------------------------------------------------- */

    POST("/eve/v1/research/runs", async (request, { from, attachSession, waitUntil, requestIp }) => {
      // Refused before anything is started or spent: with research switched
      // off there is nothing to look up, and saying so is better than a run
      // that fails deep inside the agent.
      if (!env.aisaEnabled) {
        return Response.json(
          {
            error:
              "Research is switched off on this deployment (AISA_ENABLED=false). Nothing was looked up and nothing was charged.",
          },
          { status: 503 },
        );
      }

      const limit = checkRateLimit(`research:${requestIp ?? "anonymous"}`);
      if (!limit.allowed) {
        return Response.json(
          {
            error: `Too many research requests. Try again in ${limit.retryAfterSeconds} seconds.`,
            retryAfterSeconds: limit.retryAfterSeconds,
          },
          { status: 429, headers: { "retry-after": String(limit.retryAfterSeconds) } },
        );
      }

      const body = await readProductUrl(request);
      if (!body.ok) {
        return Response.json({ error: body.reason }, { status: 400 });
      }

      const validation = validateProductUrl(body.productUrl);
      if (!validation.ok) {
        return Response.json({ error: validation.reason }, { status: 400 });
      }

      const inFlight = listRuns(50).filter((run) => run.status === "running").length;
      if (inFlight >= MAX_CONCURRENT_RUNS) {
        return Response.json(
          { error: "The research queue is full. Wait for a run to finish and try again." },
          { status: 429 },
        );
      }

      // The address names the conversation this run belongs to. It is a
      // throwaway token: the run is addressed by its session id from here on.
      const address = `run-${crypto.randomUUID()}`;

      let sessionId: string;
      try {
        const created = await from(address).create({
          auth: null,
          title: `BuyWise research: ${validation.normalized}`,
        });
        sessionId = created.session.id;
      } catch (error) {
        return Response.json(
          { error: `The research agent could not be started: ${describe(error)}` },
          { status: 502 },
        );
      }

      // The row is written before the message is sent, so the run is visible
      // to the interface before the first agent can act.
      startRun(sessionId, validation.normalized);
      recordEvent(sessionId, "run", "Research requested", validation.normalized);

      try {
        const delivery = await attachSession(sessionId).send(researchPrompt(validation.normalized), {
          auth: null,
        });
        waitUntil(supervise(sessionId, delivery));
      } catch (error) {
        failRun(sessionId, `The research agent could not be started: ${describe(error)}`, spentByRun(sessionId));
        return Response.json({ error: "The research agent could not be started." }, { status: 502 });
      }

      return Response.json(
        { runId: sessionId, status: "running", productUrl: validation.normalized },
        { status: 202 },
      );
    }),

    /* ---------------------------------------------------------------- */
    /* History                                                          */
    /* ---------------------------------------------------------------- */

    GET("/eve/v1/research/runs", async () => {
      const runs = listRuns(50).map((run) => ({
        id: run.id,
        productUrl: run.productUrl,
        canonicalName: run.canonicalName,
        retailer: run.retailer,
        verdict: run.verdict,
        confidence: run.confidence,
        status: run.status,
        startedAt: run.startedAt,
        completedAt: run.completedAt,
        durationMs: run.durationMs,
        costUsd: run.costUsd,
        sourceCount: run.sourceCount,
        error: run.error,
      }));

      return Response.json({ runs });
    }),

    /* ---------------------------------------------------------------- */
    /* One run: status, activity, report                                */
    /* ---------------------------------------------------------------- */

    GET("/eve/v1/research/runs/:runId", async (_request, { params }) => {
      const run = getRun(params.runId);
      if (!run) return Response.json({ error: "No such research run." }, { status: 404 });

      const current = markStaleIfAbandoned(run);
      const events = listEvents(params.runId);

      return Response.json({
        run: {
          id: current.id,
          productUrl: current.productUrl,
          canonicalName: current.canonicalName,
          retailer: current.retailer,
          verdict: current.verdict,
          confidence: current.confidence,
          status: current.status,
          startedAt: current.startedAt,
          completedAt: current.completedAt,
          durationMs: current.durationMs,
          costUsd: spentByRun(params.runId),
          sourceCount: current.sourceCount,
          error: current.error,
        },
        events,
        reportReady: Boolean(getReport(params.runId)),
      });
    }),

    GET("/eve/v1/research/runs/:runId/report", async (_request, { params }) => {
      const report = getReport(params.runId);
      if (!report) {
        return Response.json(
          { error: "This run has not produced a report yet." },
          { status: 404 },
        );
      }
      return Response.json(report);
    }),

    /* ---------------------------------------------------------------- */
    /* Delete a run                                                     */
    /* ---------------------------------------------------------------- */

    DELETE("/eve/v1/research/runs/:runId", async (_request, { params, attachSession }) => {
      const run = getRun(params.runId);
      if (!run) return Response.json({ error: "No such research run." }, { status: 404 });

      // Stop the agent before removing the record, so a live run does not
      // keep spending after the reader has thrown it away.
      if (run.status === "running") {
        try {
          await attachSession(params.runId).cancel();
        } catch {
          // The session may already be gone; the row still has to go.
        }
      }

      const removed = deleteRun(params.runId);
      return Response.json({ removed });
    }),
  ],
});

/* -------------------------------------------------------------------------- */
/* Helpers                                                                      */
/* -------------------------------------------------------------------------- */

type UrlBody = { ok: true; productUrl: string } | { ok: false; reason: string };

/** Read and validate the request body. */
async function readProductUrl(request: Request): Promise<UrlBody> {
  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    return { ok: false, reason: "Send a JSON body with a productUrl." };
  }

  if (!parsed || typeof parsed !== "object") {
    return { ok: false, reason: "Send a JSON body with a productUrl." };
  }

  const productUrl = (parsed as { productUrl?: unknown }).productUrl;
  if (typeof productUrl !== "string" || productUrl.trim() === "") {
    return { ok: false, reason: "Send a JSON body with a productUrl." };
  }

  return { ok: true, productUrl };
}

/**
 * The message that starts the run.
 *
 * The URL is repeated here, and asked for verbatim, because it is the one
 * thing the run is about.
 */
function researchPrompt(productUrl: string): string {
  return [
    "Research this product and produce a buying report.",
    "",
    `Product link: ${productUrl}`,
    "",
    "Call the research-product tool with that exact link — do not shorten it or drop any of its query parameters.",
  ].join("\n");
}

/**
 * Watch a run to its end.
 *
 * If the turn finishes without a report — because the model answered in prose
 * instead of calling the tool, or because the tool failed — the run is marked
 * failed with the reason. A run is never left hanging in "running" with
 * nothing behind it.
 */
async function supervise(runId: string, delivery: Delivery): Promise<void> {
  let failure: string | null = null;

  try {
    const result = await delivery.result();
    if (result.status === "failed") {
      failure = result.error?.message ?? "The research turn failed.";
    } else if (result.status === "cancelled") {
      failure = "The research turn was cancelled.";
    }
  } catch (error) {
    failure = `The research turn failed: ${describe(error)}`;
  }

  const run = getRun(runId);
  if (!run) return;

  if (run.status === "running") {
    // The turn is over but no report was produced.
    failRun(
      runId,
      failure ?? "The agent finished without producing a research report.",
      spentByRun(runId),
    );
    recordEvent(runId, "run", "Research failed", failure ?? "No report was produced.");
    return;
  }

  recordEvent(
    runId,
    "run",
    run.status === "complete" ? "Research complete" : "Research ended",
    run.status === "complete"
      ? `${run.sourceCount} sources`
      : (run.error ?? failure ?? undefined),
  );
}

/**
 * A run that has been "running" for longer than any real run takes has been
 * abandoned — most likely the agent process died mid-research. Say so rather
 * than showing a spinner forever.
 */
function markStaleIfAbandoned(run: RunSummary): RunSummary {
  if (run.status !== "running" || !run.startedAt) return run;

  const age = Date.now() - Date.parse(run.startedAt);
  if (!Number.isFinite(age) || age < STALE_AFTER_MS) return run;

  failRun(run.id, "The research run was abandoned before it finished.", spentByRun(run.id));
  recordEvent(run.id, "run", "Research abandoned", "The run did not finish in time.");

  return getRun(run.id) ?? run;
}

/** A short, safe description of an error. */
function describe(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "unknown error";
}
