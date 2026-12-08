/**
 * The research budget.
 *
 * A research run is bounded three ways, and all three are enforced here:
 *
 *  - **Time.** The whole run has a wall-clock budget, and each phase of it a
 *    shorter one. A run always ends inside the time the interface promises,
 *    whatever the upstream services do.
 *  - **Money.** A cap on how many paid AIsa calls the run may make, and a
 *    smaller cap for one agent, so no single agent can spend the run's
 *    allowance on its own. A page or a query that has already been fetched is
 *    served from the cache and costs nothing.
 *  - **Attention.** A per-agent call cap keeps an agent from spending its
 *    whole window on one source.
 *
 * Each phase is a sequence of three deadlines, and the sequence is what makes
 * the report usable:
 *
 *   1. the **lookup window** — when new paid lookups stop. After it, every
 *      tool answers with a refusal that tells the agent to stop looking and
 *      write up what it has;
 *   2. the **request deadline** — how much longer a lookup that is already
 *      running may take. A page that has already been paid for is never
 *      thrown away: a slow page still arrives, and is still used;
 *   3. the **answer deadline** — when the agent's answer must be complete.
 *      This is the time the model needs to turn what it found into its
 *      report, and it is deliberately generous: a section that is cut off
 *      half-written is a section the reader never sees.
 *
 * The turn is cut a moment after the answer deadline, and never later than
 * the end of the run.
 *
 * The budget lives in memory in the process that runs the research, keyed by
 * run id, and every research tool consults it before it spends anything. A
 * tool that is refused is not an error: it tells the model that the window is
 * closed and the model writes up what it already has.
 */

import { env } from "./env.js";

export type BudgetPhase = "identifying" | "researching" | "deciding";

export type ResearchBudget = {
  runId: string;
  startedAt: number;
  /** When the whole run must be finished. */
  deadline: number;
  maxCalls: number;
  calls: number;
  phase: BudgetPhase | "unknown";
  /** When new paid lookups stop in the current phase. */
  lookupDeadline: number;
  /** When a lookup that is already running must have finished. */
  requestDeadline: number;
  /** When the agent's answer must be complete. */
  answerDeadline: number;
  /** When the agent's turn is cut short. */
  turnDeadline: number;
  phaseMaxCalls: number;
  phaseCalls: number;
  /** Lookups made by one agent turn, keyed by that turn's session id. */
  turnCalls: Map<string, number>;
  /** Pages and queries already paid for, keyed by what was asked for. */
  cache: Map<string, unknown>;
};

/**
 * How much longer a lookup that is already running may take, past the
 * lookup window.
 *
 * Without it, a lookup started in the last seconds of the window would be
 * cut off almost immediately, and the credit spent on it would buy nothing.
 */
const LOOKUP_TAIL_MS = 10_000;

/**
 * The moment between the answer deadline and the turn being cut.
 *
 * It is the time the model's last tokens need to reach us.
 */
const TURN_SLACK_MS = 2_000;

const budgets = new Map<string, ResearchBudget>();

/** The budget of one run, created on first use. */
export function budgetFor(runId: string): ResearchBudget {
  let budget = budgets.get(runId);

  if (!budget) {
    const now = Date.now();
    budget = {
      runId,
      startedAt: now,
      deadline: now + env.researchRunBudgetMs,
      maxCalls: env.researchMaxCallsPerRun,
      calls: 0,
      phase: "unknown",
      lookupDeadline: now + env.researchRunBudgetMs,
      requestDeadline: now + env.researchRunBudgetMs,
      answerDeadline: now + env.researchRunBudgetMs,
      turnDeadline: now + env.researchRunBudgetMs,
      phaseMaxCalls: env.researchMaxCallsPerRun,
      phaseCalls: 0,
      turnCalls: new Map(),
      cache: new Map(),
    };
    budgets.set(runId, budget);
  }

  return budget;
}

/**
 * Anchor a run's deadline to when the run actually started.
 *
 * The clock starts when the reader submits the link, not when the first
 * lookup happens, so the whole run — including the model's first turn — is
 * inside the promise the interface makes.
 */
export function beginRun(runId: string, startedAtMs: number, budgetMs: number): void {
  const budget = budgetFor(runId);
  const deadline = startedAtMs + budgetMs;

  if (deadline < budget.deadline) {
    budget.deadline = deadline;
    budget.lookupDeadline = deadline;
    budget.requestDeadline = deadline;
    budget.answerDeadline = deadline;
    budget.turnDeadline = deadline;
  }
}

/** How a phase is bounded. */
export type PhaseOptions = {
  /**
   * How long new paid lookups may be made, in milliseconds.
   *
   * When it passes, every tool refuses and tells the agent to write up what
   * it has.
   */
  windowMs: number;
  /** How many paid lookups this phase may make. */
  maxCalls: number;
  /**
   * How long the agent may take to write its answer, in milliseconds.
   *
   * This is the time the model needs to turn what it found into its report.
   */
  answerMs: number;
  /**
   * How much longer a lookup that is already running may take, in
   * milliseconds. Zero for a phase that makes no lookups at all.
   */
  tailMs?: number;
  /**
   * How much of the run is kept back for a later phase, in milliseconds.
   *
   * The research phase reserves the decision's share this way, so a slow
   * research phase can never leave the report without a recommendation.
   */
  reservedMs?: number;
};

/**
 * Open a phase.
 *
 * The phase is given the smaller of its own window and what is left of the
 * run, so a phase can never run past the end of the run — and the lookup
 * window is shortened when it has to be, so that the answer still fits.
 */
export function beginPhase(
  runId: string,
  phase: BudgetPhase,
  options: PhaseOptions,
): void {
  const budget = budgetFor(runId);
  const now = Date.now();

  budget.phase = phase;
  budget.phaseCalls = 0;
  budget.phaseMaxCalls = Math.min(options.maxCalls, budget.maxCalls);

  // The phase may not run past the point where the next phase's share
  // begins. The reserve never takes more than half of what is left, so a run
  // that is nearly over still leaves the later phase a share of it.
  const left = budget.deadline - now;
  const reserve = Math.min(options.reservedMs ?? 0, Math.max(0, Math.floor(left / 2)));
  const reservedUntil = budget.deadline - reserve;

  // The lookup window is shortened when the phase has less time than it
  // asked for, so that the answer still has room.
  const tail = options.tailMs ?? LOOKUP_TAIL_MS;
  const available = reservedUntil - now;
  const window = Math.max(
    0,
    Math.min(options.windowMs, available - tail - options.answerMs - TURN_SLACK_MS),
  );

  budget.lookupDeadline = now + window;
  budget.requestDeadline = Math.min(budget.lookupDeadline + tail, reservedUntil);
  budget.answerDeadline = Math.min(budget.requestDeadline + options.answerMs, reservedUntil);
  budget.turnDeadline = Math.min(budget.answerDeadline + TURN_SLACK_MS, budget.deadline);
}

/** Milliseconds left before a new paid lookup would be refused. */
export function remainingMs(runId: string): number {
  const budget = budgetFor(runId);
  return budget.lookupDeadline - Date.now();
}

/** Milliseconds left before a running lookup must have finished. */
export function requestRemainingMs(runId: string): number {
  const budget = budgetFor(runId);
  return budget.requestDeadline - Date.now();
}

/** Milliseconds left before the current phase's agent turn is cut short. */
export function turnRemainingMs(runId: string): number {
  const budget = budgetFor(runId);
  return budget.turnDeadline - Date.now();
}

/** Milliseconds left in the whole run. */
export function runRemainingMs(runId: string): number {
  const budget = budgetFor(runId);
  return budget.deadline - Date.now();
}

export type CallDecision =
  | { allowed: true; lookupsLeft: number }
  | { allowed: false; reason: string };

/**
 * Ask for permission to make one paid lookup.
 *
 * Every limit is checked before anything is sent, so a refused call costs
 * nothing and reaches no upstream service.
 */
export function allowCall(runId: string, turnId: string): CallDecision {
  const budget = budgetFor(runId);
  const now = Date.now();

  if (now >= budget.deadline) {
    return { allowed: false, reason: STOP_LOOKING };
  }
  if (now >= budget.lookupDeadline) {
    return { allowed: false, reason: STOP_LOOKING };
  }
  if (budget.calls >= budget.maxCalls) {
    return {
      allowed: false,
      reason: `This run has used all ${budget.maxCalls} of its research lookups. ${STOP_LOOKING}`,
    };
  }
  if (budget.phaseCalls >= budget.phaseMaxCalls) {
    return {
      allowed: false,
      reason: `This part of the research has used all ${budget.phaseMaxCalls} of its lookups. ${STOP_LOOKING}`,
    };
  }

  const usedByTurn = budget.turnCalls.get(turnId) ?? 0;
  if (usedByTurn >= env.researchMaxCallsPerAgent) {
    return {
      allowed: false,
      reason: `You have used all ${env.researchMaxCallsPerAgent} of your research lookups. ${STOP_LOOKING}`,
    };
  }

  budget.calls += 1;
  budget.phaseCalls += 1;
  budget.turnCalls.set(turnId, usedByTurn + 1);

  return { allowed: true, lookupsLeft: budget.maxCalls - budget.calls };
}

/**
 * What a refusal says.
 *
 * It is written so the model stops: a lookup that is refused is not an error
 * to retry, and the answer the agent has already found is worth more than
 * another lookup.
 */
const STOP_LOOKING =
  "Do not look anything else up. Write your final answer now, using only what you have already found.";

/** Lookups still available to the whole run. */
export function lookupsLeft(runId: string): number {
  const budget = budgetFor(runId);
  return Math.max(0, budget.maxCalls - budget.calls);
}

/** Lookups still available to one agent turn. */
export function turnLookupsLeft(runId: string, turnId: string): number {
  const budget = budgetFor(runId);
  const used = budget.turnCalls.get(turnId) ?? 0;
  return Math.max(0, env.researchMaxCallsPerAgent - used);
}

/* -------------------------------------------------------------------------- */
/* Cache                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * A page or a query that has already been paid for.
 *
 * The key is what was asked for, so two agents asking for the same retailer
 * page share one call — the second one is free.
 */
export function cacheGet<T>(
  runId: string | null | undefined,
  key: string,
): T | undefined {
  if (!runId) return undefined;
  return budgetFor(runId).cache.get(key) as T | undefined;
}

/** Remember a page or query, so it is never paid for twice. */
export function cacheSet(
  runId: string | null | undefined,
  key: string,
  value: unknown,
): void {
  if (!runId) return;
  budgetFor(runId).cache.set(key, value);
}

/** Drop a run's budget. Called when a run is finished or abandoned. */
export function releaseBudget(runId: string): void {
  budgets.delete(runId);
}
