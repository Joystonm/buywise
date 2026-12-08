/**
 * Spend control.
 *
 * AIsa calls cost money, so every call is recorded and checked against two
 * limits: a cap on a single request (sent to AIsa as `X-Aisa-Max-Price-USD`)
 * and a cap on total spend per day. The daily cap is the one that matters
 * when something goes wrong — a runaway loop cannot drain the balance.
 */

import { db } from "./db.js";
import { env } from "./env.js";

function dayKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/** USD spent since midnight UTC. */
export function spentToday(): number {
  const row = db()
    .prepare(`SELECT COALESCE(SUM(cost_usd), 0) AS total FROM aisa_calls WHERE ts >= ?`)
    .get(`${dayKey()}T00:00:00.000Z`) as { total?: number } | undefined;
  return row?.total ?? 0;
}

/** USD spent by one research run. */
export function spentByRun(runId: string): number {
  const row = db()
    .prepare(`SELECT COALESCE(SUM(cost_usd), 0) AS total FROM aisa_calls WHERE run_id = ?`)
    .get(runId) as { total?: number } | undefined;
  return row?.total ?? 0;
}

/** Credits spent by one research run — what the user is actually charged. */
export function creditsByRun(runId: string): number {
  const row = db()
    .prepare(`SELECT COALESCE(SUM(credits), 0) AS total FROM aisa_calls WHERE run_id = ?`)
    .get(runId) as { total?: number } | undefined;
  return row?.total ?? 0;
}

/** Credits spent since midnight UTC. */
export function creditsToday(): number {
  const row = db()
    .prepare(`SELECT COALESCE(SUM(credits), 0) AS total FROM aisa_calls WHERE ts >= ?`)
    .get(`${dayKey()}T00:00:00.000Z`) as { total?: number } | undefined;
  return row?.total ?? 0;
}

/** How many paid calls one research run made. */
export function callsByRun(runId: string): number {
  const row = db()
    .prepare(`SELECT COUNT(*) AS total FROM aisa_calls WHERE run_id = ?`)
    .get(runId) as { total?: number } | undefined;
  return row?.total ?? 0;
}

export class SpendLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SpendLimitError";
  }
}

/**
 * Throw when the daily budget is used up.
 *
 * Called before every paid upstream request.
 */
export function assertWithinBudget(): void {
  const limit = Number(env.aisaMaxDailyUsd);
  if (!Number.isFinite(limit) || limit <= 0) return;

  const spent = spentToday();
  if (spent >= limit) {
    throw new SpendLimitError(
      `Daily research budget reached ($${spent.toFixed(2)} of $${limit.toFixed(2)}). Research is paused until tomorrow.`,
    );
  }
}

/**
 * Throw when one research run has spent its own allowance.
 *
 * A run that keeps searching — or one that loops on a failing source — must
 * not be able to spend the whole day's budget on its own.
 */
export function assertRunWithinBudget(runId: string | null | undefined): void {
  if (!runId) return;

  const limit = Number(env.aisaMaxPricePerRunUsd);
  if (!Number.isFinite(limit) || limit <= 0) return;

  const spent = spentByRun(runId);
  if (spent >= limit) {
    throw new SpendLimitError(
      `This research run reached its budget ($${spent.toFixed(2)} of $${limit.toFixed(2)}). Research stopped here.`,
    );
  }
}

/** Record what a call cost. */
export function recordCall(
  endpoint: string,
  costUsd: number,
  credits = 0,
  runId?: string | null,
): void {
  db()
    .prepare(
      `INSERT INTO aisa_calls (run_id, endpoint, cost_usd, credits, ts) VALUES (?, ?, ?, ?, ?)`,
    )
    .run(runId ?? null, endpoint, costUsd, credits, new Date().toISOString());
}
