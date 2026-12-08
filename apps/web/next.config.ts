import { fileURLToPath } from "node:url";

import type { NextConfig } from "next";
import { withEve } from "eve/next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
};

// The agent project lives at the repository root, two levels above this app.
// `eveRoot` is resolved against the working directory the process was started
// in, so it is made absolute here — from this file's own location — and is
// therefore the same whether the app is started from the repository root or
// from inside apps/web.
const eveRoot = fileURLToPath(new URL("../..", import.meta.url));

export default withEve(nextConfig, { eveRoot });
