import { fileURLToPath } from "node:url";

import type { NextConfig } from "next";
import { withEve } from "eve/next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Next 16 runs a background "dev validation" worker pool under Turbopack
  // (`experimental.devValidationWorker`, on by default). It validates server
  // components in a child process, and on Windows those children die while a
  // dynamic route renders — which surfaces as "Jest worker encountered 2
  // child process exceptions, exceeding retry limit" and takes every dynamic
  // route down with it. Turning the pool off falls back to Next's in-process
  // validation path. This is a dev-only setting: it has no effect on
  // `next build` or on the production server.
  //
  // `scripts/dev.mjs` also builds with webpack on Windows, which is the
  // belt-and-braces fix: webpack spawns no such child process at all.
  experimental: { devValidationWorker: false },
};

// The agent project lives at the repository root, two levels above this app.
// `eveRoot` is resolved against the working directory the process was started
// in, so it is made absolute here — from this file's own location — and is
// therefore the same whether the app is started from the repository root or
// from inside apps/web.
const eveRoot = fileURLToPath(new URL("../..", import.meta.url));

export default withEve(nextConfig, { eveRoot });
