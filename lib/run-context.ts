/**
 * Run identity.
 *
 * A research run is identified by the eve session that the orchestrator runs
 * in. Subagents can find that session through their parent link, so every
 * tool can attribute its spend to the right run without the model having to
 * pass an id around.
 *
 * The same context also carries the id of the agent turn making the call,
 * which is what the budget uses to keep one agent from spending the run's
 * whole allowance.
 */

type SessionLike = {
  id: string;
  parent?: { rootSessionId: string };
};

/** Which run a lookup belongs to. */
export function runIdFromContext(ctx: { session: SessionLike }): string {
  return ctx.session.parent?.rootSessionId ?? ctx.session.id;
}

/** The agent turn making a lookup, identified by its own session id. */
export function turnIdFromContext(ctx: { session: SessionLike }): string {
  return ctx.session.id;
}

/** Which run and which agent turn a lookup belongs to. */
export type ResearchContext = {
  runId: string;
  /** The session id of the agent turn making the lookup. */
  turnId: string;
};

/** Both identifiers, as the research primitives want them. */
export function researchContextFrom(ctx: { session: SessionLike }): ResearchContext {
  return { runId: runIdFromContext(ctx), turnId: turnIdFromContext(ctx) };
}
