/**
 * Rate limiting.
 *
 * Two limits protect the research budget and the upstream services:
 *
 *   - a per-caller limit on how often a run may be started;
 *   - a global limit on how many runs may be in flight at once.
 *
 * The per-caller counter lives in this process. That is enough for a
 * single-instance deployment and for the demo; a multi-instance deployment
 * would move it to shared storage.
 */

import { env } from "./env.js";

type Bucket = { timestamps: number[] };

const buckets = new Map<string, Bucket>();
let lastSweep = Date.now();

/** Drop buckets that have gone quiet, so the map cannot grow without bound. */
function sweep(windowMs: number): void {
  const now = Date.now();
  if (now - lastSweep < windowMs) return;
  lastSweep = now;

  for (const [key, bucket] of buckets) {
    bucket.timestamps = bucket.timestamps.filter((time) => now - time < windowMs);
    if (bucket.timestamps.length === 0) buckets.delete(key);
  }
}

export type RateLimitResult = {
  allowed: boolean;
  /** How long the caller should wait, in seconds. */
  retryAfterSeconds: number;
  remaining: number;
};

/**
 * Allow `limit` calls per minute for one caller.
 */
export function checkRateLimit(key: string, limit = env.rateLimitPerMinute): RateLimitResult {
  const windowMs = 60_000;
  sweep(windowMs);

  const now = Date.now();
  const bucket = buckets.get(key) ?? { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((time) => now - time < windowMs);

  if (bucket.timestamps.length >= limit) {
    const oldest = bucket.timestamps[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    buckets.set(key, bucket);
    return { allowed: false, retryAfterSeconds, remaining: 0 };
  }

  bucket.timestamps.push(now);
  buckets.set(key, bucket);
  return { allowed: true, retryAfterSeconds: 0, remaining: limit - bucket.timestamps.length };
}
