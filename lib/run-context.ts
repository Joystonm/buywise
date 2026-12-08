/**
 * Run identity.
 *
 * A research run is identified by the eve session that the orchestrator runs
 * in. Subagents can find that session through their parent link, so every
 * tool can attribute its spend to the right run without the model having to
 * pass an id around.
 */

type SessionLike = {
  id: string;
  parent?: { rootSessionId: string };
};

export function runIdFromContext(ctx: { session: SessionLike }): string {
  return ctx.session.parent?.rootSessionId ?? ctx.session.id;
}
