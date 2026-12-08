/**
 * Persistence.
 *
 * BuyWise keeps research history in SQLite via Node's built-in `node:sqlite`
 * module — no native dependency, no external service. The database file lives
 * outside the public folder and is never served to the browser; the UI reads
 * it through server-side API routes only.
 */

import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { env } from "./env.js";
import type { ResearchReport } from "./schemas.js";
import type { SourceRecord } from "./evidence.js";

let database: DatabaseSync | null = null;

function open(): DatabaseSync {
  const path = resolve(process.cwd(), env.databasePath);
  mkdirSync(dirname(path), { recursive: true });

  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(`
    CREATE TABLE IF NOT EXISTS runs (
      id             TEXT PRIMARY KEY,
      product_url    TEXT NOT NULL,
      canonical_name TEXT,
      retailer       TEXT,
      verdict        TEXT,
      confidence     REAL,
      status         TEXT NOT NULL DEFAULT 'running',
      started_at     TEXT,
      completed_at   TEXT,
      duration_ms    INTEGER,
      cost_usd       REAL NOT NULL DEFAULT 0,
      error          TEXT
    );

    CREATE TABLE IF NOT EXISTS reports (
      run_id        TEXT PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE,
      payload       TEXT NOT NULL,
      completed_at  TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sources (
      run_id       TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
      source_id    TEXT NOT NULL,
      url          TEXT NOT NULL,
      title        TEXT,
      site         TEXT,
      kind         TEXT,
      retrieved_at TEXT,
      snippet      TEXT,
      price        REAL,
      currency     TEXT,
      rating       REAL,
      review_count INTEGER,
      PRIMARY KEY (run_id, source_id)
    );

    CREATE TABLE IF NOT EXISTS events (
      id      INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id  TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
      ts      TEXT NOT NULL,
      type    TEXT NOT NULL,
      label   TEXT,
      detail  TEXT
    );

    -- The source catalogue. Only research tools write here, so every URL in
    -- the catalogue came back from a real upstream response. Agents cite
    -- these ids; the orchestrator refuses any id that is not in this table.
    CREATE TABLE IF NOT EXISTS catalog_sources (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      url          TEXT NOT NULL UNIQUE,
      title        TEXT,
      site         TEXT,
      kind         TEXT,
      retrieved_at TEXT NOT NULL,
      snippet      TEXT,
      price        REAL,
      currency     TEXT,
      rating       REAL,
      review_count INTEGER,
      tool         TEXT NOT NULL
    );

    -- Which run retrieved which source. Lets the workspace show a live count
    -- of the sources a run has actually pulled in.
    CREATE TABLE IF NOT EXISTS catalog_refs (
      run_id    TEXT NOT NULL,
      source_id INTEGER NOT NULL,
      PRIMARY KEY (run_id, source_id)
    );

    -- Every paid AIsa call, so spend can be capped and attributed to a run.
    CREATE TABLE IF NOT EXISTS aisa_calls (
      id        INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id    TEXT,
      endpoint  TEXT NOT NULL,
      cost_usd  REAL NOT NULL DEFAULT 0,
      ts        TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_runs_completed ON runs(completed_at DESC);
    CREATE INDEX IF NOT EXISTS idx_events_run ON events(run_id, id);
    CREATE INDEX IF NOT EXISTS idx_aisa_calls_ts ON aisa_calls(ts);
    CREATE INDEX IF NOT EXISTS idx_catalog_refs_run ON catalog_refs(run_id);
  `);

  // AIsa reports what a call cost in credits, and the column that records
  // that was added after the first databases were created.
  const columns = db.prepare("PRAGMA table_info(aisa_calls)").all() as { name?: string }[];
  if (!columns.some((column) => column.name === "credits")) {
    db.exec("ALTER TABLE aisa_calls ADD COLUMN credits REAL NOT NULL DEFAULT 0");
  }

  return db;
}

export function db(): DatabaseSync {
  if (!database) database = open();
  return database;
}

/* -------------------------------------------------------------------------- */
/* Runs                                                                       */
/* -------------------------------------------------------------------------- */

export type RunStatus = "running" | "complete" | "failed";

export type RunSummary = {
  id: string;
  productUrl: string;
  canonicalName: string | null;
  retailer: string | null;
  verdict: string | null;
  confidence: number | null;
  status: RunStatus;
  startedAt: string | null;
  completedAt: string | null;
  durationMs: number | null;
  costUsd: number;
  error: string | null;
  sourceCount: number;
};

/**
 * Record the start of a run.
 *
 * The row is created before the agent is triggered, so the run is visible to
 * the interface from the first second. Re-running this for an existing id
 * refreshes the product URL and status without losing history.
 */
export function startRun(id: string, productUrl: string): void {
  db()
    .prepare(
      `INSERT INTO runs (id, product_url, status, started_at)
       VALUES (?, ?, 'running', ?)
       ON CONFLICT(id) DO UPDATE SET
         product_url = excluded.product_url,
         started_at = COALESCE(runs.started_at, excluded.started_at)`,
    )
    .run(id, productUrl, new Date().toISOString());
}

/**
 * Make sure a run row exists.
 *
 * A research tool can record an event before the run row has been written by
 * whoever started it, so this is called before every event write.
 */
export function ensureRun(id: string, productUrl = ""): void {
  db()
    .prepare(
      `INSERT INTO runs (id, product_url, status, started_at)
       VALUES (?, ?, 'running', ?)
       ON CONFLICT(id) DO NOTHING`,
    )
    .run(id, productUrl, new Date().toISOString());
}

export function completeRun(
  id: string,
  report: ResearchReport,
  durationMs: number,
): void {
  const connection = db();
  const payload = JSON.stringify(report);
  const sourceRows = report.sources ?? [];

  connection.exec("BEGIN");
  try {
    connection
      .prepare(
        `INSERT INTO runs
           (id, product_url, canonical_name, retailer, verdict, confidence,
            status, started_at, completed_at, duration_ms, cost_usd, error)
         VALUES (?, ?, ?, ?, ?, ?, 'complete', ?, ?, ?, ?, NULL)
         ON CONFLICT(id) DO UPDATE SET
           canonical_name = excluded.canonical_name,
           retailer = excluded.retailer,
           verdict = excluded.verdict,
           confidence = excluded.confidence,
           status = 'complete',
           completed_at = excluded.completed_at,
           duration_ms = excluded.duration_ms,
           cost_usd = excluded.cost_usd,
           error = NULL`,
      )
      .run(
        id,
        report.productUrl,
        report.identity.canonicalName,
        report.retailer ?? null,
        report.decision.verdict,
        report.decision.confidence,
        report.completedAt,
        report.completedAt,
        durationMs,
        report.costUsd,
      );

    connection
      .prepare(
        `INSERT INTO reports (run_id, payload, completed_at) VALUES (?, ?, ?)
         ON CONFLICT(run_id) DO UPDATE SET payload = excluded.payload, completed_at = excluded.completed_at`,
      )
      .run(id, payload, report.completedAt);

    const insertSource = connection.prepare(
      `INSERT OR REPLACE INTO sources
         (run_id, source_id, url, title, site, kind, retrieved_at, snippet, price, currency, rating, review_count)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const source of sourceRows) {
      insertSource.run(
        id,
        source.id,
        source.url,
        source.title,
        source.site,
        source.kind,
        source.retrievedAt,
        source.snippet ?? null,
        source.price ?? null,
        source.currency ?? null,
        source.rating ?? null,
        source.reviewCount ?? null,
      );
    }
    connection.exec("COMMIT");
  } catch (error) {
    connection.exec("ROLLBACK");
    throw error;
  }
}

export function failRun(id: string, message: string, costUsd = 0): void {
  db()
    .prepare(
      `INSERT INTO runs (id, product_url, status, started_at, completed_at, cost_usd, error)
       VALUES (?, '', 'failed', ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         status = 'failed', error = excluded.error,
         completed_at = excluded.completed_at, cost_usd = excluded.cost_usd`,
    )
    .run(id, new Date().toISOString(), new Date().toISOString(), costUsd, message.slice(0, 500));
}

export function listRuns(limit = 50): RunSummary[] {
  const rows = db()
    .prepare(
      `SELECT r.id, r.product_url, r.canonical_name, r.retailer, r.verdict, r.confidence,
              r.status, r.started_at, r.completed_at, r.duration_ms, r.cost_usd, r.error,
              (SELECT COUNT(*) FROM catalog_refs c WHERE c.run_id = r.id) AS source_count
         FROM runs r
        ORDER BY COALESCE(r.completed_at, r.started_at, r.rowid) DESC
        LIMIT ?`,
    )
    .all(limit) as Record<string, unknown>[];

  return rows.map((row) => ({
    id: row.id as string,
    productUrl: row.product_url as string,
    canonicalName: (row.canonical_name as string | null) ?? null,
    retailer: (row.retailer as string | null) ?? null,
    verdict: (row.verdict as string | null) ?? null,
    confidence: (row.confidence as number | null) ?? null,
    status: row.status as RunStatus,
    startedAt: (row.started_at as string | null) ?? null,
    completedAt: (row.completed_at as string | null) ?? null,
    durationMs: (row.duration_ms as number | null) ?? null,
    costUsd: (row.cost_usd as number | null) ?? 0,
    error: (row.error as string | null) ?? null,
    sourceCount: (row.source_count as number | null) ?? 0,
  }));
}

export function getRun(id: string): RunSummary | null {
  const rows = db()
    .prepare(
      `SELECT r.id, r.product_url, r.canonical_name, r.retailer, r.verdict, r.confidence,
              r.status, r.started_at, r.completed_at, r.duration_ms, r.cost_usd, r.error,
              (SELECT COUNT(*) FROM catalog_refs c WHERE c.run_id = r.id) AS source_count
         FROM runs r WHERE r.id = ?`,
    )
    .all(id) as Record<string, unknown>[];

  if (rows.length === 0) return null;
  const row = rows[0];
  return {
    id: row.id as string,
    productUrl: row.product_url as string,
    canonicalName: (row.canonical_name as string | null) ?? null,
    retailer: (row.retailer as string | null) ?? null,
    verdict: (row.verdict as string | null) ?? null,
    confidence: (row.confidence as number | null) ?? null,
    status: row.status as RunStatus,
    startedAt: (row.started_at as string | null) ?? null,
    completedAt: (row.completed_at as string | null) ?? null,
    durationMs: (row.duration_ms as number | null) ?? null,
    costUsd: (row.cost_usd as number | null) ?? 0,
    error: (row.error as string | null) ?? null,
    sourceCount: (row.source_count as number | null) ?? 0,
  };
}

export function getReport(id: string): (ResearchReport & { sources?: SourceRecord[] }) | null {
  const row = db()
    .prepare(`SELECT payload FROM reports WHERE run_id = ?`)
    .get(id) as { payload?: string } | undefined;
  if (!row?.payload) return null;

  const report = JSON.parse(row.payload) as ResearchReport;
  const sourceRows = db()
    .prepare(
      `SELECT source_id, url, title, site, kind, retrieved_at, snippet, price, currency, rating, review_count
         FROM sources WHERE run_id = ? ORDER BY source_id`,
    )
    .all(id) as Record<string, unknown>[];

  report.sources = sourceRows.map((source) => ({
    id: source.source_id as string,
    url: source.url as string,
    title: (source.title as string | null) ?? "",
    site: (source.site as string | null) ?? "",
    kind: (source.kind as SourceRecord["kind"]) ?? "review",
    retrievedAt: (source.retrieved_at as string | null) ?? "",
    ...(source.snippet ? { snippet: source.snippet as string } : {}),
    ...(source.price !== null ? { price: source.price as number } : {}),
    ...(source.currency !== null ? { currency: source.currency as string } : {}),
    ...(source.rating !== null ? { rating: source.rating as number } : {}),
    ...(source.review_count !== null ? { reviewCount: source.review_count as number } : {}),
    tool: "db",
  }));

  return report;
}

export function deleteRun(id: string): boolean {
  const connection = db();

  connection.exec("BEGIN");
  try {
    // catalog_refs has no foreign key, so it is cleared by hand. The catalogue
    // entries themselves stay: another run may cite the same pages.
    connection.prepare(`DELETE FROM catalog_refs WHERE run_id = ?`).run(id);
    const result = connection.prepare(`DELETE FROM runs WHERE id = ?`).run(id);
    connection.exec("COMMIT");
    return Number(result.changes ?? 0) > 0;
  } catch (error) {
    connection.exec("ROLLBACK");
    throw error;
  }
}

/**
 * How many distinct sources one run has pulled in so far.
 *
 * Counted live, so the workspace can show the number growing while the
 * research is still running.
 */
export function countRunSources(runId: string): number {
  const row = db()
    .prepare(`SELECT COUNT(*) AS total FROM catalog_refs WHERE run_id = ?`)
    .get(runId) as { total?: number } | undefined;
  return row?.total ?? 0;
}

/* -------------------------------------------------------------------------- */
/* Progress events                                                            */
/* -------------------------------------------------------------------------- */

export type RunEvent = {
  id: number;
  ts: string;
  type: string;
  label: string | null;
  detail: string | null;
};

export function recordEvent(
  runId: string,
  type: string,
  label?: string,
  detail?: string,
): void {
  // A tool can report activity before the run row exists, so make sure it does.
  ensureRun(runId);
  db()
    .prepare(
      `INSERT INTO events (run_id, ts, type, label, detail) VALUES (?, ?, ?, ?, ?)`,
    )
    .run(runId, new Date().toISOString(), type, label ?? null, detail ?? null);
}

export function listEvents(runId: string): RunEvent[] {
  const rows = db()
    .prepare(`SELECT id, ts, type, label, detail FROM events WHERE run_id = ? ORDER BY id`)
    .all(runId) as Record<string, unknown>[];

  return rows.map((row) => ({
    id: row.id as number,
    ts: row.ts as string,
    type: row.type as string,
    label: (row.label as string | null) ?? null,
    detail: (row.detail as string | null) ?? null,
  }));
}
