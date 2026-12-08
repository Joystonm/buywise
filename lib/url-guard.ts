/**
 * URL validation for user-supplied product links.
 *
 * BuyWise never fetches a user URL from the Next.js process — the fetch is
 * performed by AIsa/Firecrawl. This guard therefore protects two things:
 *  1. We never forward a URL that points at internal infrastructure
 *     (SSRF / internal network probing through a third party).
 *  2. We never forward a malformed or non-http(s) URL into a paid upstream
 *     call, which would waste budget and produce confusing errors.
 */

import { env } from "./env.js";

/** Hostnames that must never be forwarded upstream. */
const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "instance-data",
]);

/** Hostname suffixes that must never be forwarded upstream. */
const BLOCKED_HOST_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".intranet",
  ".lan",
];

export type UrlValidation =
  | { ok: true; url: URL; normalized: string }
  | { ok: false; reason: string };

/** True when a hostname resolves to an IP literal rather than a DNS name. */
function ipLiteral(hostname: string): boolean {
  // IPv4
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return true;
  // IPv6 (bracketed form is stripped by URL parsing)
  return hostname.includes(":");
}

function isPrivateIPv4(host: string): boolean {
  const parts = host.split(".").map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true; // malformed → treat as unsafe
  }
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 0) return true;
  if (a === 169 && b === 254) return true; // link-local (AWS/GCP metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // private
  if (a === 192 && b === 168) return true; // private
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast + reserved
  return false;
}

function isPrivateIPv6(host: string): boolean {
  const h = host.toLowerCase();
  if (h === "::1" || h === "::") return true;
  if (h.startsWith("fe80")) return true; // link-local
  if (/^f[cd]/.test(h)) return true; // unique local
  if (h.startsWith("::ffff:")) return isPrivateIPv4(h.slice("::ffff:".length));
  return false;
}

/** Schemes that are never a product link, and that are refused by name. */
const REFUSED_SCHEMES = /^(javascript|data|vbscript|file|ftp|gopher|mailto|tel|blob|about):/i;

/**
 * Validate a user-supplied product URL.
 *
 * Returns a normalized URL string safe to forward upstream.
 */
export function validateProductUrl(raw: string): UrlValidation {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return { ok: false, reason: "Enter a product link to research." };
  if (trimmed.length > env.maxUrlLength) {
    return { ok: false, reason: `That link is too long (max ${env.maxUrlLength} characters).` };
  }

  // Caught before URL parsing so the reason names the real problem rather
  // than blaming the URL's syntax.
  if (REFUSED_SCHEMES.test(trimmed)) {
    return { ok: false, reason: "Only http and https links are supported." };
  }

  // Accept a bare host by assuming https, which is what users actually paste.
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return { ok: false, reason: "That does not look like a valid URL." };
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, reason: "Only http and https links are supported." };
  }

  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");

  if (!hostname || hostname.length > 253) {
    return { ok: false, reason: "That link has an invalid hostname." };
  }
  if (BLOCKED_HOSTNAMES.has(hostname)) {
    return { ok: false, reason: "That hostname cannot be researched." };
  }
  if (BLOCKED_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) {
    return { ok: false, reason: "That hostname cannot be researched." };
  }
  if (ipLiteral(hostname)) {
    const bare = hostname.replace(/^\[|\]$/g, "");
    const unsafe = bare.includes(":")
      ? isPrivateIPv6(bare)
      : isPrivateIPv4(bare);
    if (unsafe) {
      return { ok: false, reason: "Links to private or local addresses cannot be researched." };
    }
  } else if (!hostname.includes(".")) {
    // A single-label host ("not-a-url") is not a public DNS name. Accepting it
    // would start a run that spends a paid upstream call on a hostname that
    // cannot exist. IP literals are exempt — they are handled just above.
    return { ok: false, reason: "That does not look like a product link." };
  }
  if (url.username || url.password) {
    return { ok: false, reason: "Links with embedded credentials cannot be researched." };
  }
  if (url.port && !["", "80", "443"].includes(url.port)) {
    return { ok: false, reason: "Links on non-standard ports cannot be researched." };
  }

  // Drop the fragment; keep the query (variant/selection often lives there).
  url.hash = "";

  return { ok: true, url, normalized: url.toString() };
}

/** Well-known retailer hosts, used to seed the retailer-detection rules. */
export const RETAILER_HOST_PATTERNS: { label: string; test: (host: string) => boolean }[] = [
  { label: "Amazon", test: (h) => h === "amazon.com" || h.endsWith(".amazon.com") || h === "amazon.co.uk" || h.endsWith(".amazon.co.uk") || h.endsWith(".amazon.in") || h.endsWith(".amazon.de") },
  { label: "Flipkart", test: (h) => h === "flipkart.com" || h.endsWith(".flipkart.com") },
  { label: "Walmart", test: (h) => h === "walmart.com" || h.endsWith(".walmart.com") },
  { label: "eBay", test: (h) => h === "ebay.com" || h.endsWith(".ebay.com") || h.endsWith(".ebay.co.uk") },
  { label: "Best Buy", test: (h) => h === "bestbuy.com" || h.endsWith(".bestbuy.com") },
  { label: "Target", test: (h) => h === "target.com" || h.endsWith(".target.com") },
  { label: "Newegg", test: (h) => h === "newegg.com" || h.endsWith(".newegg.com") },
  { label: "B&H Photo", test: (h) => h === "bhphotovideo.com" || h.endsWith(".bhphotovideo.com") },
  { label: "Apple", test: (h) => h === "apple.com" || h.endsWith(".apple.com") },
  { label: "Samsung", test: (h) => h === "samsung.com" || h.endsWith(".samsung.com") },
  { label: "Dell", test: (h) => h === "dell.com" || h.endsWith(".dell.com") },
  { label: "HP", test: (h) => h === "hp.com" || h.endsWith(".hp.com") },
  { label: "Lenovo", test: (h) => h === "lenovo.com" || h.endsWith(".lenovo.com") },
  { label: "Google Store", test: (h) => h === "store.google.com" },
  { label: "Bose", test: (h) => h === "bose.com" || h.endsWith(".bose.com") },
  { label: "Sony", test: (h) => h === "sony.com" || h.endsWith(".sony.com") },
  { label: "Nike", test: (h) => h === "nike.com" || h.endsWith(".nike.com") },
  { label: "Croma", test: (h) => h === "croma.com" || h.endsWith(".croma.com") },
  { label: "Reliance Digital", test: (h) => h === "reliancedigital.in" || h.endsWith(".reliancedigital.in") },
  { label: "Ajio", test: (h) => h === "ajio.com" || h.endsWith(".ajio.com") },
  { label: "Myntra", test: (h) => h === "myntra.com" || h.endsWith(".myntra.com") },
];

/** Best-effort retailer label for a hostname. */
export function detectRetailer(hostname: string): string | null {
  const host = hostname.toLowerCase().replace(/^www\./, "");
  for (const pattern of RETAILER_HOST_PATTERNS) {
    if (pattern.test(host)) return pattern.label;
  }
  return null;
}
