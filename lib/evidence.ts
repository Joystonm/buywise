/**
 * Evidence ledger.
 *
 * Every fact BuyWise shows must be traceable to a URL that a tool actually
 * returned. The ledger is the mechanism that makes that true:
 *
 *   1. Tools register sources here and get back a short, stable ID (`s1`,
 *      `s2`, …). IDs are minted by the ledger, never by a model.
 *   2. Agents cite those IDs in their structured output (`sourceIds`).
 *   3. The orchestrator validates every cited ID against the ledger before
 *      persisting a report. Unknown IDs are dropped and reported.
 *
 * Because IDs are only ever minted from a real tool response, a hallucinated
 * citation cannot survive validation — it resolves to nothing and is removed.
 */

export type SourceKind =
  | "retailer"
  | "review"
  | "forum"
  | "video"
  | "news"
  | "spec"
  | "manual"
  | "marketplace";

export type SourceRecord = {
  id: string;
  url: string;
  title: string;
  /** Hostname, used as the display source name. */
  site: string;
  kind: SourceKind;
  /** When the source was retrieved (ISO-8601). */
  retrievedAt: string;
  /** Short excerpt from the source, when the tool returned one. */
  snippet?: string;
  /** Publisher-provided rating, when the tool returned one. */
  rating?: number | null;
  /** Number of reviews behind `rating`, when known. */
  reviewCount?: number | null;
  /** Retailer price parsed from the source, when the tool returned one. */
  price?: number | null;
  currency?: string | null;
  /** The tool that produced this source, for traceability. */
  tool: string;
};

export type EvidenceLedger = {
  /**
   * Record a source and return its id.
   *
   * `title` and `site` are optional — when they are missing the ledger
   * derives a label from the URL, so a source can never go unlabelled.
   */
  add(
    input: Omit<SourceRecord, "id" | "retrievedAt" | "title" | "site"> & {
      retrievedAt?: string;
      title?: string;
      site?: string;
    },
  ): string;
  get(id: string): SourceRecord | undefined;
  all(): SourceRecord[];
  has(id: string): boolean;
  /** Drop every ID that is not in the ledger. Returns the surviving IDs. */
  validate(ids: string[]): { kept: string[]; dropped: string[] };
  /** Resolve IDs to records, in ledger order, without duplicates. */
  resolve(ids: string[]): SourceRecord[];
  size(): number;
};

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "unknown";
  }
}

/** A short, human-readable label for the site a source came from. */
function siteName(url: string): string {
  const host = hostOf(url);
  const known: Record<string, string> = {
    "amazon.com": "Amazon",
    "flipkart.com": "Flipkart",
    "walmart.com": "Walmart",
    "ebay.com": "eBay",
    "bestbuy.com": "Best Buy",
    "target.com": "Target",
    "newegg.com": "Newegg",
    "bhphotovideo.com": "B&H Photo",
    "apple.com": "Apple",
    "samsung.com": "Samsung",
    "dell.com": "Dell",
    "lenovo.com": "Lenovo",
    "store.google.com": "Google Store",
    "bose.com": "Bose",
    "sony.com": "Sony",
    "nike.com": "Nike",
    "croma.com": "Croma",
    "reliancedigital.in": "Reliance Digital",
    "ajio.com": "AJIO",
    "myntra.com": "Myntra",
    "reddit.com": "Reddit",
    "youtube.com": "YouTube",
    "wikipedia.org": "Wikipedia",
    "amazon.in": "Amazon",
  };
  if (known[host]) return known[host];
  const parts = host.split(".");
  const registrable = parts.length >= 2 ? parts.slice(-2).join(".") : host;
  const label = registrable.split(".")[0];
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function createEvidenceLedger(): EvidenceLedger {
  const records = new Map<string, SourceRecord>();
  // Normalised-URL → ID, so the same page is never cited twice.
  const byUrl = new Map<string, string>();
  let counter = 0;

  function normalize(url: string): string {
    try {
      const parsed = new URL(url);
      parsed.hash = "";
      // Tracking parameters never change which page this is.
      for (const key of [...parsed.searchParams.keys()]) {
        if (/^(utm_|ref|ref_|gclid|fbclid|mc_|pvid|spm|tag|aff|irclickid)/i.test(key)) {
          parsed.searchParams.delete(key);
        }
      }
      return parsed.toString().replace(/\/$/, "");
    } catch {
      return url.trim();
    }
  }

  return {
    add(input) {
      const key = normalize(input.url);
      const existing = byUrl.get(key);
      if (existing) {
        // Duplicate source: enrich the existing record rather than minting a
        // second ID for the same page.
        const record = records.get(existing)!;
        if (record.price === undefined && input.price !== undefined) record.price = input.price;
        if (record.currency === undefined && input.currency !== undefined) record.currency = input.currency;
        if (record.rating === undefined && input.rating !== undefined) record.rating = input.rating;
        if (record.reviewCount === undefined && input.reviewCount !== undefined) {
          record.reviewCount = input.reviewCount;
        }
        if (!record.snippet && input.snippet) record.snippet = input.snippet;
        return existing;
      }

      counter += 1;
      const id = `s${counter}`;
      const record: SourceRecord = {
        id,
        url: input.url,
        title: input.title || siteName(input.url),
        site: input.site || siteName(input.url),
        kind: input.kind,
        retrievedAt: input.retrievedAt ?? new Date().toISOString(),
        ...(input.snippet ? { snippet: input.snippet } : {}),
        ...(input.rating !== undefined ? { rating: input.rating } : {}),
        ...(input.reviewCount !== undefined ? { reviewCount: input.reviewCount } : {}),
        ...(input.price !== undefined ? { price: input.price } : {}),
        ...(input.currency !== undefined ? { currency: input.currency } : {}),
        tool: input.tool,
      };
      records.set(id, record);
      byUrl.set(key, id);
      return id;
    },

    get(id) {
      return records.get(id);
    },

    all() {
      return [...records.values()];
    },

    has(id) {
      return records.has(id);
    },

    validate(ids) {
      const kept: string[] = [];
      const dropped: string[] = [];
      for (const id of ids ?? []) {
        if (records.has(id)) {
          if (!kept.includes(id)) kept.push(id);
        } else if (!dropped.includes(id)) {
          dropped.push(id);
        }
      }
      return { kept, dropped };
    },

    resolve(ids) {
      const out: SourceRecord[] = [];
      for (const id of ids ?? []) {
        const record = records.get(id);
        if (record && !out.includes(record)) out.push(record);
      }
      return out;
    },

    size() {
      return records.size;
    },
  };
}
