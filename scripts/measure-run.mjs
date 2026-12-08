/**
 * Measure one research run, end to end.
 *
 * Starts a run against the local app and follows it until it finishes,
 * printing how long each stage took. This is how the run's budgets are
 * checked: the whole run should finish inside RESEARCH_RUN_BUDGET_MS
 * (two and a half minutes by default), and the number of paid lookups is
 * what it cost.
 *
 *   node --env-file=.env scripts/measure-run.mjs <product-url>
 *
 * It talks only to the local app. It never prints a key.
 */

const BASE = process.env.BUYWISE_URL ?? "http://localhost:3000";
const productUrl = process.argv[2];

if (!productUrl) {
  console.error("usage: node scripts/measure-run.mjs <product-url>");
  process.exit(1);
}

const started = Date.now();
const elapsed = () => `${((Date.now() - started) / 1000).toFixed(1)}s`;

const created = await fetch(`${BASE}/eve/v1/research/runs`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ productUrl }),
});

if (!created.ok) {
  console.error(`the run was refused: ${created.status} ${await created.text()}`);
  process.exit(1);
}

const { runId } = await created.json();
console.log(`run ${runId} started`);

let lastEvent = 0;
let lastStatus = "";

for (;;) {
  await new Promise((resolve) => setTimeout(resolve, 1000));

  const response = await fetch(`${BASE}/eve/v1/research/runs/${runId}`);
  const body = await response.json();
  const run = body.run;

  for (const event of body.events ?? []) {
    if (event.id > lastEvent) {
      lastEvent = event.id;
      console.log(`  ${elapsed()}  ${event.type.padEnd(5)} ${event.label} ${event.detail ?? ""}`);
    }
  }

  if (run.status !== lastStatus) {
    lastStatus = run.status;
    console.log(`  ${elapsed()}  status: ${run.status}`);
  }

  if (run.status !== "running") {
    console.log(`\nfinished in ${elapsed()}`);
    console.log(`  verdict:    ${run.verdict ?? "none"}`);
    console.log(`  confidence: ${run.confidence ?? "none"}`);
    console.log(`  sources:    ${run.sourceCount}`);
    console.log(`  lookups:    ${run.lookups} paid lookups, ${run.credits} credits`);
    console.log(`  duration:   ${run.durationMs ?? "?"}ms recorded`);
    if (run.error) console.log(`  error:      ${run.error}`);
    break;
  }

  if (Date.now() - started > 8 * 60 * 1000) {
    console.error("\nthe run is still going after eight minutes — this is a bug.");
    process.exit(1);
  }
}
