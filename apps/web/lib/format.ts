/**
 * Formatting helpers.
 *
 * Small, pure functions that turn report values into the words a reader sees.
 */

import type { BuyingVerdict } from "./verdicts";

/** Money, in the currency the retailer used. */
export function formatPrice(
  amount: number | null | undefined,
  currency: string | null | undefined,
): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return "—";

  const code = currency && /^[A-Za-z]{3}$/.test(currency) ? currency.toUpperCase() : undefined;

  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code ?? "USD",
      maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${code ?? ""}`.trim();
  }
}

/** A percentage from a 0–1 confidence value. */
export function formatConfidence(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${Math.round(value * 100)}%`;
}

/** How long ago something happened, in words. */
export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return "—";

  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return "—";

  const seconds = Math.round((Date.now() - time) / 1000);
  if (seconds < 0) return "just now";
  if (seconds < 45) return "just now";
  if (seconds < 90) return "a minute ago";

  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minutes ago`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;

  const days = Math.round(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;

  return new Date(time).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/** A precise timestamp, for the places where "3 days ago" is not enough. */
export function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return "—";
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return "—";
  return new Date(time).toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** A duration in milliseconds, as words. */
export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return "—";
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes < 60) return rest > 0 ? `${minutes}m ${rest}s` : `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

/** Spend, to the cent. */
export function formatCost(usd: number | null | undefined): string {
  if (usd === null || usd === undefined || !Number.isFinite(usd)) return "—";
  if (usd === 0) return "$0.00";
  return `$${usd.toFixed(2)}`;
}

/** The host of a URL, without the `www.`. */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** The verdict, as a word rather than an enum value. */
export function verdictLabel(verdict: BuyingVerdict | string | null | undefined): string {
  switch (verdict) {
    case "buy":
      return "Buy";
    case "buy_with_caution":
      return "Buy with caution";
    case "wait":
      return "Wait";
    case "skip":
      return "Skip";
    case "insufficient_evidence":
      return "Not enough evidence";
    default:
      return "Unknown";
  }
}
