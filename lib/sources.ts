/**
 * The source catalogue.
 *
 * A row here can only be written by a research tool, and only from a URL that
 * an upstream API actually returned. That makes the catalogue the root of
 * trust for the whole app: the orchestrator validates every citation against
 * it, so a citation that no tool produced is removed rather than displayed.
 *
 * Ids are `s1`, `s2`, … minted by SQLite, and are stable across runs.
 */

import { db } from "./db.js";
import type { SourceKind } from "./evidence.js";

export type CatalogSource = {
  id: string;
  url: string;
  title: string;
  site: string;
  kind: SourceKind;
  retrievedAt: string;
  snippet?: string;
  price?: number | null;
  currency?: string | null;
  rating?: number | null;
  reviewCount?: number | null;
  tool: string;
};

export type RegisterInput = {
  url: string;
  title?: string | null;
  site?: string | null;
  kind: SourceKind;
  snippet?: string | null;
  price?: number | null;
  currency?: string | null;
  rating?: number | null;
  reviewCount?: number | null;
  tool: string;
};

/** Normalise a URL so the same page is never catalogued twice. */
export function normalizeUrl(raw: string): string {
  try {
    const url = new URL(raw);
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_|ref_|gclid|fbclid|mc_|pvid|spm|tag|aff|irclickid|_encoding)/i.test(key)) {
        url.searchParams.delete(key);
      }
    }
    return url.toString();
  } catch {
    return raw.trim();
  }
}

function rowToSource(row: Record<string, unknown>): CatalogSource {
  return {
    id: `s${row.id}`,
    url: row.url as string,
    title: (row.title as string | null) ?? "",
    site: (row.site as string | null) ?? "",
    kind: (row.kind as SourceKind) ?? "review",
    retrievedAt: (row.retrieved_at as string | null) ?? "",
    ...(row.snippet ? { snippet: row.snippet as string } : {}),
    price: (row.price as number | null) ?? null,
    currency: (row.currency as string | null) ?? null,
    rating: (row.rating as number | null) ?? null,
    reviewCount: (row.review_count as number | null) ?? null,
    tool: (row.tool as string | null) ?? "",
  };
}

/**
 * Record a source and return it with its minted id.
 *
 * Registering the same URL twice returns the original record, so a citation
 * always points at one page with one id.
 */
export function registerSource(input: RegisterInput, runId?: string | null): CatalogSource {
  const url = normalizeUrl(input.url);
  const retrievedAt = new Date().toISOString();

  const result = db()
    .prepare(
      `INSERT INTO catalog_sources
         (url, title, site, kind, retrieved_at, snippet, price, currency, rating, review_count, tool)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(url) DO UPDATE SET
         snippet = COALESCE(catalog_sources.snippet, excluded.snippet),
         price = COALESCE(catalog_sources.price, excluded.price),
         currency = COALESCE(catalog_sources.currency, excluded.currency),
         rating = COALESCE(catalog_sources.rating, excluded.rating),
         review_count = COALESCE(catalog_sources.review_count, excluded.review_count)
       RETURNING id, url, title, site, kind, retrieved_at, snippet, price, currency, rating, review_count, tool`,
    )
    .get(
      url,
      input.title ?? null,
      input.site ?? null,
      input.kind,
      retrievedAt,
      input.snippet ?? null,
      input.price ?? null,
      input.currency ?? null,
      input.rating ?? null,
      input.reviewCount ?? null,
      input.tool,
    ) as Record<string, unknown>;

  const source = rowToSource(result);
  if (runId) linkSourceToRun(runId, source.id);

  return source;
}

/**
 * Link a source to the run that retrieved it.
 *
 * This is what lets the interface show a live count of the sources a run has
 * pulled in while it is still working.
 */
export function linkSourceToRun(runId: string, sourceId: string): void {
  const numeric = Number(sourceId.replace(/^s/i, ""));
  if (!Number.isInteger(numeric)) return;

  try {
    db()
      .prepare(
        `INSERT INTO catalog_refs (run_id, source_id) VALUES (?, ?)
           ON CONFLICT(run_id, source_id) DO NOTHING`,
      )
      .run(runId, numeric);
  } catch {
    // The link is a convenience for the interface, not part of the trust chain.
  }
}

export function getSource(id: string): CatalogSource | undefined {
  const numeric = Number(id.replace(/^s/i, ""));
  if (!Number.isInteger(numeric)) return undefined;

  const row = db()
    .prepare(
      `SELECT id, url, title, site, kind, retrieved_at, snippet, price, currency, rating, review_count, tool
         FROM catalog_sources WHERE id = ?`,
    )
    .get(numeric) as Record<string, unknown> | undefined;

  return row ? rowToSource(row) : undefined;
}

/** Resolve ids to catalogue records, skipping any id that does not exist. */
export function resolveSources(ids: string[]): CatalogSource[] {
  const out: CatalogSource[] = [];
  const seen = new Set<string>();

  for (const id of ids ?? []) {
    if (seen.has(id)) continue;
    seen.add(id);
    const source = getSource(id);
    if (source) out.push(source);
  }

  return out;
}

/** Split ids into the ones the catalogue knows and the ones it does not. */
export function validateSourceIds(ids: string[]): { kept: string[]; dropped: string[] } {
  const kept: string[] = [];
  const dropped: string[] = [];

  for (const id of ids ?? []) {
    if (getSource(id)) {
      if (!kept.includes(id)) kept.push(id);
    } else if (!dropped.includes(id)) {
      dropped.push(id);
    }
  }

  return { kept, dropped };
}

/** Every URL the catalogue knows — used to police the final report text. */
export function knownUrls(): Set<string> {
  const rows = db().prepare(`SELECT url FROM catalog_sources`).all() as {
    url: string;
  }[];
  return new Set(rows.map((row) => normalizeUrl(row.url)));
}

/** Every source in the catalogue, oldest first. */
export function listSources(): CatalogSource[] {
  const rows = db()
    .prepare(
      `SELECT id, url, title, site, kind, retrieved_at, snippet, price, currency, rating, review_count, tool
         FROM catalog_sources ORDER BY id`,
    )
    .all() as Record<string, unknown>[];

  return rows.map(rowToSource);
}

/**
 * A compact, human-readable list of sources for an agent to cite from.
 *
 * The decision agent has no research tools of its own — it reasons over what
 * the other agents found — so it needs to know which source id belongs to
 * which page.
 */
export function catalogueDigest(sources: CatalogSource[]): string {
  if (sources.length === 0) return "(no sources were retrieved)";

  return sources
    .map((source) => {
      const bits = [`[${source.id}]`, source.site || source.url, source.title];
      if (source.price !== null && source.price !== undefined) {
        bits.push(`${source.price} ${source.currency ?? ""}`.trim());
      }
      if (source.rating !== null && source.rating !== undefined) {
        bits.push(`rating ${source.rating}`);
      }
      return `${bits.join(" — ")} (${source.url})`;
    })
    .join("\n");
}
