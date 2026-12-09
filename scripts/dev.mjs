/**
 * Start BuyWise locally: the eve agent and the Next.js app.
 *
 * `eve/next` normally starts the agent itself, by running eve's CLI beside
 * the Next.js server. eve 1.10's CLI refuses to run below Node 24, so on a
 * machine with an older Node this script starts the agent itself — through
 * eve's own CLI entry point, without the version gate (see ./eve-cli.mjs) —
 * and points the Next.js app at it with `EVE_BASE_URL`, which is eve's
 * documented way of using an agent you started yourself.
 *
 * If a Node 24+ *is* installed, that path is used instead: the app runs
 * entirely under it and eve/next starts the agent as usual.
 *
 * On Windows the app is built by webpack rather than Turbopack. Turbopack
 * runs parts of the dev server in child processes, and on Windows those
 * children die at load time ("STATUS_DLL_INIT_FAILED"), which surfaces as
 * "Jest worker encountered 2 child process exceptions, exceeding retry
 * limit" and takes every dynamic route down with it (vercel/next.js#96412).
 * webpack has no such child process, and the app is the same either way.
 * `BUYWISE_NEXT_DEV=turbopack` forces Turbopack, `=webpack` forces webpack.
 *
 * Both processes are ours, so both are shut down together.
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { findNode24 } from "./find-node24.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const NEXT_BIN = join(ROOT, "node_modules", "next", "dist", "bin", "next");
const EVE_CLI = join(ROOT, "scripts", "eve-cli.mjs");

/** How long the agent is given to compile and start. */
const READY_TIMEOUT_MS = 180_000;

if (!existsSync(NEXT_BIN)) {
  console.error(`[buywise] Next.js is not installed (${NEXT_BIN} is missing). Run npm install first.`);
  process.exit(1);
}

/** A port nothing is using right now. */
function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

/** Start a child and hand back its process. */
function start(command, args, options = {}) {
  const child = spawn(command, args, {
    cwd: ROOT,
    stdio: options.stdio ?? "inherit",
    env: { ...process.env, ...(options.env ?? {}) },
  });
  return child;
}

/** Kill a child and its tree, without throwing if it is already gone. */
function stop(child) {
  if (!child || child.killed || child.exitCode !== null) return;
  try {
    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      child.kill("SIGTERM");
    }
  } catch {
    /* already gone */
  }
}

/* -------------------------------------------------------------------------- */
/* The agent                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Start eve's dev server and resolve with the URL it listens on.
 *
 * eve allows one dev server per project: if one is already running, `eve dev`
 * says so and points at it instead of starting a second. Both that URL and a
 * freshly started one are handled here.
 *
 * Its output is forwarded with an `[eve:dev]` prefix, the way eve's own
 * Next.js integration does, so the two processes are told apart in the log.
 */
async function startAgent() {
  const port = await freePort();

  const child = start(process.execPath, [EVE_CLI, "dev", "--no-ui", "--port", String(port)], {
    stdio: ["ignore", "pipe", "pipe"],
  });

  let settled = false;
  let buffer = "";
  let resolveReady;
  let rejectReady;

  const ready = new Promise((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });

  const timer = setTimeout(() => {
    if (settled) return;
    settled = true;
    rejectReady(new Error("The agent did not start within three minutes."));
  }, READY_TIMEOUT_MS);

  const read = (text) => {
    buffer += text;
    // eve prefixes its own dev-server lines with "[eve:dev]"; those are left
    // alone so the log does not end up with the marker twice.
    process.stdout.write(text.replace(/^(?!\[eve:dev\]|$)/gm, "[eve:dev] "));
    if (settled) return;

    // eve prints "[DEV] ready at http://127.0.0.1:<port>".
    const started = /\[DEV\][^\n]*?(https?:\/\/[^\s]+)/.exec(buffer);
    if (started) {
      settled = true;
      clearTimeout(timer);
      resolveReady({ url: started[1], started: true });
      return;
    }

    // Or: "A dev server is already running for this app at <url>".
    const existing = /already running[^\n]*?(https?:\/\/[^\s]+)/i.exec(buffer);
    if (existing) {
      settled = true;
      clearTimeout(timer);
      resolveReady({ url: existing[1], started: false });
    }
  };

  child.stdout.on("data", (chunk) => read(chunk.toString()));
  child.stderr.on("data", (chunk) => read(chunk.toString()));

  child.on("exit", (code, signal) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    rejectReady(new Error(`The agent stopped before it was ready (code ${code}, signal ${signal}).`));
  });

  return { child, ready };
}

/* -------------------------------------------------------------------------- */
/* The app                                                                     */
/* -------------------------------------------------------------------------- */

const node24 = findNode24();

/**
 * Which bundler the dev server should use.
 *
 * Turbopack is Next's default and is used everywhere except on Windows,
 * where its child processes die at load time (see the note at the top of
 * this file).
 */
function bundler() {
  const asked = (process.env.BUYWISE_NEXT_DEV ?? "").toLowerCase();
  if (asked === "webpack") return "webpack";
  if (asked === "turbopack") return "turbopack";
  return process.platform === "win32" ? "webpack" : "turbopack";
}

const useWebpack = bundler() === "webpack";
const devArgs = [NEXT_BIN, "dev", "apps/web", ...(useWebpack ? ["--webpack"] : [])];

let agent = null;
let app = null;

if (node24) {
  // A Node 24+ is installed: run everything under it and let eve/next start
  // the agent the usual way.
  console.log(`[buywise] running under Node v${node24.major} (${node24.binary})`);
  app = start(node24.binary, devArgs);
} else {
  // No Node 24+: start the agent here, and point the app at it.
  console.log(`[buywise] no Node 24 found (this machine runs ${process.version}); starting the agent directly`);
  agent = await startAgent();
  const { url, started } = await agent.ready;
  console.log(`[buywise] agent ${started ? "ready" : "already running"} at ${url}`);
  // An agent that was already running is not ours to stop.
  agent.ours = started;
  app = start(process.execPath, devArgs, {
    env: { EVE_BASE_URL: url },
  });
}

console.log(`[buywise] app building with ${useWebpack ? "webpack" : "Turbopack"}`);

/* -------------------------------------------------------------------------- */
/* One lifetime for both                                                       */
/* -------------------------------------------------------------------------- */

let shuttingDown = false;

function shutdown(code) {
  if (shuttingDown) return;
  shuttingDown = true;
  stop(app);
  // An agent that was already running belongs to whoever started it.
  if (agent?.ours) stop(agent.child);
  process.exit(code ?? 0);
}

app.on("exit", (code, signal) => {
  if (signal) {
    shutdown(1);
    return;
  }
  shutdown(code ?? 0);
});

app.on("error", (error) => {
  console.error(`[buywise] could not start the app: ${error.message}`);
  shutdown(1);
});

agent?.child.on("exit", () => {
  // Only an agent this script started is this script's to wait for.
  if (!shuttingDown && agent?.ours) {
    console.error("[buywise] the agent stopped; stopping the app too");
    shutdown(1);
  }
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => shutdown(0));
}
