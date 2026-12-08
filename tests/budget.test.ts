/**
 * The research budget.
 *
 * A research run has to finish inside the time the interface promises, and
 * it has to spend less credit than it used to. Both are enforced by the
 * budget, before anything is sent upstream, so these tests need no network
 * and no key.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  allowCall,
  beginPhase,
  beginRun,
  budgetFor,
  cacheGet,
  cacheSet,
  releaseBudget,
  remainingMs,
  requestRemainingMs,
  turnLookupsLeft,
  turnRemainingMs,
} from "../lib/budget.js";
import { env } from "../lib/env.js";

test("a run may not make more lookups than it was given", () => {
  const runId = "run-budget-cap";
  releaseBudget(runId);

  const budget = budgetFor(runId);

  // A different agent turn each time, so only the run's own cap applies.
  const decisions = [];
  for (let index = 0; index < budget.maxCalls; index += 1) {
    decisions.push(allowCall(runId, `turn-${index}`));
  }

  assert.ok(
    decisions.every((decision) => decision.allowed),
    `the first ${budget.maxCalls} lookups are allowed`,
  );

  const refused = allowCall(runId, "one-more-turn");
  assert.equal(refused.allowed, false, "the lookup past the cap is refused");
  assert.match(
    refused.allowed === false ? refused.reason : "",
    /lookups/,
    "the refusal says the lookups are used up",
  );

  releaseBudget(runId);
});

test("one agent cannot spend the run's whole allowance", () => {
  const runId = "run-agent-cap";
  releaseBudget(runId);

  const decisions = [];
  for (let index = 0; index < env.researchMaxCallsPerAgent; index += 1) {
    decisions.push(allowCall(runId, "greedy-turn"));
  }

  assert.ok(
    decisions.every((decision) => decision.allowed),
    `the agent's own ${env.researchMaxCallsPerAgent} lookups are allowed`,
  );

  const refused = allowCall(runId, "greedy-turn");
  assert.equal(refused.allowed, false, "the same agent is cut off");
  assert.match(
    refused.allowed === false ? refused.reason : "",
    /your research lookups/i,
    "the refusal names the agent's own allowance",
  );

  // Another agent in the same run is still allowed to look.
  assert.equal(allowCall(runId, "other-turn").allowed, true);

  releaseBudget(runId);
});

test("a phase gets its own window and its own share of the calls", () => {
  const runId = "run-phase";
  releaseBudget(runId);

  beginPhase(runId, "researching", { windowMs: 60_000, maxCalls: 5, answerMs: 25_000 });

  const budget = budgetFor(runId);
  assert.equal(budget.phase, "researching");
  assert.equal(budget.phaseMaxCalls, 5);

  const decisions = [];
  for (let index = 0; index < 5; index += 1) {
    decisions.push(allowCall(runId, `turn-${index}`));
  }
  assert.ok(decisions.every((decision) => decision.allowed), "the phase's calls are allowed");

  const refused = allowCall(runId, "one-more-turn");
  assert.equal(refused.allowed, false, "the phase's calls are capped");

  releaseBudget(runId);
});

test("a page that was already paid for is never paid for twice", () => {
  const runId = "run-cache";
  releaseBudget(runId);

  cacheSet(runId, "page:https://example.com/p/1", { content: "the page" });

  const hit = cacheGet<{ content: string }>(runId, "page:https://example.com/p/1");
  assert.equal(hit?.content, "the page");
  assert.equal(cacheGet(runId, "page:https://example.com/p/2"), undefined);

  releaseBudget(runId);
});

test("the run's clock is what the tools are given", () => {
  const runId = "run-clock";
  releaseBudget(runId);

  beginPhase(runId, "identifying", { windowMs: 30_000, maxCalls: 5, answerMs: 25_000 });
  const left = remainingMs(runId);
  assert.ok(left > 0 && left <= 30_000, "the phase has time left");
  assert.ok(turnLookupsLeft(runId, "turn-a") > 0, "the agent has lookups left");

  releaseBudget(runId);
});

test("the phase's deadlines come in order: look, then answer", () => {
  const runId = "run-order";
  releaseBudget(runId);

  beginPhase(runId, "identifying", { windowMs: 20_000, maxCalls: 5, answerMs: 25_000 });

  const budget = budgetFor(runId);
  assert.ok(
    budget.lookupDeadline < budget.requestDeadline,
    "a lookup may still be running after the window closes",
  );
  assert.ok(
    budget.requestDeadline < budget.answerDeadline,
    "the answer is written after the last lookup has finished",
  );
  assert.ok(
    budget.answerDeadline < budget.turnDeadline,
    "the turn is cut after the answer is due, not before",
  );
  assert.ok(
    budget.answerDeadline - budget.requestDeadline >= 25_000 - 1_000,
    "the agent is given the whole answer window",
  );

  releaseBudget(runId);
});

test("the turn outlives the lookup window, so the agent can still answer", () => {
  const runId = "run-grace";
  releaseBudget(runId);

  beginPhase(runId, "identifying", { windowMs: 30_000, maxCalls: 5, answerMs: 25_000 });

  const lookupWindow = remainingMs(runId);
  const requestWindow = requestRemainingMs(runId);
  const turnWindow = turnRemainingMs(runId);

  assert.ok(requestWindow > lookupWindow, "a running lookup is allowed to finish");
  assert.ok(turnWindow > requestWindow, "the answer is written after it");

  releaseBudget(runId);
});

test("a lookup is refused once the window closes, while the turn is still open", () => {
  const runId = "run-window-closed";
  releaseBudget(runId);

  beginPhase(runId, "identifying", { windowMs: 30_000, maxCalls: 5, answerMs: 25_000 });

  // The window closes now. The agent still has time to write up what it
  // found, but it may not look anything else up.
  budgetFor(runId).lookupDeadline = Date.now() - 1;

  const refused = allowCall(runId, "turn-a");
  assert.equal(refused.allowed, false, "no new lookup is allowed");
  assert.match(
    refused.allowed === false ? refused.reason : "",
    /write your final answer/i,
    "the refusal tells the agent to answer with what it has",
  );

  assert.ok(turnRemainingMs(runId) > 0, "the turn is still open, so the answer is not lost");

  releaseBudget(runId);
});

test("the research phase leaves the decision its share of the run", () => {
  const runId = "run-reserve";
  releaseBudget(runId);

  beginRun(runId, Date.now() - 5_000, env.researchRunBudgetMs);
  beginPhase(runId, "researching", {
    windowMs: env.researchParallelBudgetMs,
    maxCalls: 10,
    answerMs: env.researchAnswerMs,
    reservedMs: env.researchDecideReserveMs,
  });

  const budget = budgetFor(runId);
  assert.ok(
    budget.turnDeadline <= budget.deadline - env.researchDecideReserveMs + 2_000,
    "the research phase stops before the decision's share begins",
  );
  assert.ok(
    budget.turnDeadline > Date.now(),
    "the research phase still has time to work",
  );

  releaseBudget(runId);
});

test("a nearly finished run still leaves the last phase a share of what is left", () => {
  const runId = "run-reserve-short";
  releaseBudget(runId);

  // The run has thirty seconds left and the decision wants forty.
  beginRun(runId, Date.now() - (env.researchRunBudgetMs - 30_000), env.researchRunBudgetMs);
  beginPhase(runId, "researching", {
    windowMs: env.researchParallelBudgetMs,
    maxCalls: 10,
    answerMs: env.researchAnswerMs,
    reservedMs: env.researchDecideReserveMs,
  });

  const budget = budgetFor(runId);
  assert.ok(
    budget.turnDeadline <= budget.deadline,
    "the research phase never runs past the end of the run",
  );
  assert.ok(
    budget.deadline - budget.turnDeadline >= 10_000,
    "at least ten seconds are kept for the decision",
  );

  releaseBudget(runId);
});

test("the decision phase is given its answer time and no lookups at all", () => {
  const runId = "run-decide";
  releaseBudget(runId);

  beginRun(runId, Date.now(), env.researchRunBudgetMs);
  beginPhase(runId, "deciding", {
    windowMs: 0,
    maxCalls: 0,
    answerMs: env.researchDecideBudgetMs,
  });

  const refused = allowCall(runId, "decision-turn");
  assert.equal(refused.allowed, false, "the decision makes no paid lookups");

  const budget = budgetFor(runId);
  assert.ok(
    budget.answerDeadline - Date.now() >= env.researchDecideBudgetMs - 1_000,
    "the decision has the whole of its answer time",
  );

  releaseBudget(runId);
});

test("no phase can outlive the run, whatever it asks for", () => {
  const runId = "run-overrun";
  releaseBudget(runId);

  beginRun(runId, Date.now(), env.researchRunBudgetMs);
  beginPhase(runId, "researching", {
    windowMs: 600_000,
    maxCalls: 10,
    answerMs: 600_000,
  });

  const budget = budgetFor(runId);
  assert.ok(budget.turnDeadline <= budget.deadline, "the phase is inside the run");
  assert.ok(budget.lookupDeadline <= budget.deadline, "the window is inside the run");

  releaseBudget(runId);
});

test("the whole run finishes inside the time the interface promises", () => {
  const runId = "run-plan";
  releaseBudget(runId);

  // The clock is moved by hand: this walks the plan the orchestrator
  // follows, with every phase using the whole of its allowance, and asks
  // the only question that matters — does the reader get an answer in time?
  const realNow = Date.now;
  const start = 1_700_000_000_000;
  let now = start;
  Date.now = () => now;

  try {
    // The reader submits the link.
    beginRun(runId, now, env.researchRunBudgetMs);

    // The root agent's first turn, before the workflow starts.
    now += 8_000;

    beginPhase(runId, "identifying", {
      windowMs: env.researchIdentifyBudgetMs,
      maxCalls: Math.ceil(env.researchMaxCallsPerRun * 0.3),
      answerMs: env.researchAnswerMs,
    });
    now = budgetFor(runId).turnDeadline;

    beginPhase(runId, "researching", {
      windowMs: env.researchParallelBudgetMs,
      maxCalls: Math.ceil(env.researchMaxCallsPerRun * 0.75),
      answerMs: env.researchAnswerMs,
      reservedMs: env.researchDecideReserveMs,
    });
    now = budgetFor(runId).turnDeadline;

    beginPhase(runId, "deciding", {
      windowMs: 0,
      maxCalls: 0,
      answerMs: env.researchDecideBudgetMs,
      tailMs: 0,
    });
    now = budgetFor(runId).turnDeadline;

    const total = now - start;

    assert.ok(
      total <= env.researchRunBudgetMs,
      `the run's worst case (${total}ms) is inside its budget (${env.researchRunBudgetMs}ms)`,
    );
    assert.ok(
      total <= 180_000,
      `the run's worst case (${total}ms) is inside three minutes`,
    );
    assert.ok(
      budgetFor(runId).answerDeadline - budgetFor(runId).lookupDeadline >= 20_000,
      "the decision is still given time to write its answer",
    );
  } finally {
    Date.now = realNow;
    releaseBudget(runId);
  }
});
