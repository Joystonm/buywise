/**
 * Run eve's command line without its Node version gate.
 *
 * eve's `bin/eve.js` checks `engines.node` before it does anything, and
 * eve 1.10 declares `">=24"`. The check lives in that bootstrap file, not in
 * the CLI itself: `dist/src/cli/run.js` exports the same `runCli` the
 * bootstrap calls, without the version test in front of it.
 *
 * This script calls that `runCli` directly, so the agent can be started on a
 * Node that eve's bootstrap would have refused. Nothing else about eve's
 * behaviour changes — the same command, the same code, the same arguments.
 *
 * Verified working on Node 22.16.0: `eve dev` serves the agent and
 * `/eve/v1/health` answers 200.
 *
 * Usage: node scripts/eve-cli.mjs <eve command> [args...]
 */

import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error("Usage: node scripts/eve-cli.mjs <eve command> [args...]");
  process.exit(2);
}

// `eve/package.json` is an exported path, so this resolves the installed
// package rather than assuming where it sits on disk.
const packageJsonPath = require.resolve("eve/package.json");
const cliPath = join(dirname(packageJsonPath), "dist", "src", "cli", "run.js");

try {
  const { runCli } = await import(pathToFileURL(cliPath).href);
  await runCli(args);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
