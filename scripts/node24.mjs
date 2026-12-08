/**
 * Run a command under Node.js 24 or newer.
 *
 * eve 1.10's CLI declares `engines.node: ">=24"` and refuses to start below
 * it. `eve/next` starts the agent by running that CLI (`eve dev`) beside the
 * Next.js server, so *both* `npm run dev` and `npm run build` need Node 24 —
 * not just the production build.
 *
 * This launcher finds a suitable Node (see ./find-node24.mjs) and re-runs the
 * command with it. The child inherits that Node's `process.execPath`, which
 * is what eve's CLI checks, so the agent starts.
 *
 * If no Node 24 is found the script explains what is missing and exits. It
 * never runs the command on an old Node, because eve would fail later with a
 * much less obvious message.
 *
 * Usage: node scripts/node24.mjs <command> [args...]
 */

import { spawn } from "node:child_process";
import process from "node:process";

import { findNode24, MINIMUM_MAJOR } from "./find-node24.mjs";

const args = process.argv.slice(2);

if (args.length === 0) {
  console.error("Usage: node scripts/node24.mjs <command> [args...]");
  process.exit(2);
}

const chosen = findNode24();

if (!chosen) {
  console.error(
    [
      `Node.js ${MINIMUM_MAJOR} or newer is required: eve 1.10's CLI declares`,
      `engines.node ">=${MINIMUM_MAJOR}" and refuses to start below it, and the`,
      "agent is started by running that CLI.",
      "",
      `This machine is running ${process.version}.`,
      "",
      "Either install a newer Node —",
      "  winget install OpenJS.NodeJS.LTS",
      "",
      "or point $BUYWISE_NODE24 at a Node 24+ binary you trust, and the app",
      "will be started under it:",
      "  set BUYWISE_NODE24=C:\\path\\to\\node.exe",
      "",
      "`npm run dev` does not need this: it starts the agent without the CLI.",
    ].join("\n"),
  );
  process.exit(1);
}

console.log(`[buywise] running under Node v${chosen.major} (${chosen.binary})`);

const child = spawn(chosen.binary, args, { stdio: "inherit" });

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});

child.on("error", (error) => {
  console.error(`[buywise] could not start ${args[0]}: ${error.message}`);
  process.exit(1);
});
