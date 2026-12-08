/**
 * Evidence ledger tests.
 *
 * The ledger is what makes BuyWise's no-fabrication promise mechanical rather
 * than aspirational: only a real tool response can mint a source id, and any
 * citation that does not resolve against the ledger is dropped before a
 * report is persisted.
 *
 * These tests pin that behaviour down.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { createEvidenceLedger } from "../lib/evidence.js";

const SONY = "https://electronics.sony.com/audio/headphones/headband/p/wh1000xm5-b";

test("the ledger mints ids and remembers the source", () => {
  const ledger = createEvidenceLedger();
  const id = ledger.add({ url: SONY, title: "Sony WH-1000XM5", kind: "retailer", tool: "firecrawl.scrape" });

  assert.equal(id, "s1");
  const record = ledger.get(id);
  assert.ok(record);
  assert.equal(record.url, SONY);
  assert.equal(record.tool, "firecrawl.scrape");
  assert.ok(record.retrievedAt);
});

test("the same page is never catalogued twice", () => {
  const ledger = createEvidenceLedger();
  const first = ledger.add({ url: SONY, title: "Sony WH-1000XM5", kind: "retailer", tool: "firecrawl.scrape" });
  const second = ledger.add({ url: SONY, title: "Sony WH-1000XM5 again", kind: "retailer", tool: "firecrawl.scrape" });

  assert.equal(second, first);
  assert.equal(ledger.size(), 1);
});

test("tracking parameters do not create a second record", () => {
  const ledger = createEvidenceLedger();
  const first = ledger.add({ url: SONY, kind: "retailer", tool: "firecrawl.scrape" });
  const second = ledger.add({
    url: `${SONY}?utm_source=newsletter&ref=twitter`,
    kind: "retailer",
    tool: "firecrawl.search",
  });

  assert.equal(second, first);
  assert.equal(ledger.size(), 1);
});

test("a repeated page is enriched rather than duplicated", () => {
  const ledger = createEvidenceLedger();
  const id = ledger.add({ url: SONY, kind: "retailer", tool: "firecrawl.scrape" });
  const same = ledger.add({ url: SONY, kind: "retailer", tool: "ebay.search", price: 198 });

  assert.equal(same, id);
  const record = ledger.get(id);
  assert.equal(record?.price, 198);
});

test("validate drops citations that no tool minted", () => {
  const ledger = createEvidenceLedger();
  const real = ledger.add({ url: SONY, kind: "retailer", tool: "firecrawl.scrape" });

  const { kept, dropped } = ledger.validate([real, "s99", "made-up", real]);

  assert.deepEqual(kept, [real]);
  assert.deepEqual(dropped, ["s99", "made-up"]);
  assert.equal(ledger.has("s99"), false);
});

test("validate copes with a missing list", () => {
  const ledger = createEvidenceLedger();
  const result = ledger.validate(undefined as unknown as string[]);
  assert.deepEqual(result.kept, []);
  assert.deepEqual(result.dropped, []);
});

test("resolve returns each source once, in the order asked for", () => {
  const ledger = createEvidenceLedger();
  const a = ledger.add({ url: SONY, kind: "retailer", tool: "firecrawl.scrape" });
  const b = ledger.add({ url: "https://www.reddit.com/r/SonyHeadphones/comments/1y5yi13/", kind: "forum", tool: "reddit.comments" });

  const resolved = ledger.resolve([b, a, b]);

  assert.equal(resolved.length, 2);
  assert.equal(resolved[0].id, b);
  assert.equal(resolved[1].id, a);
});

test("a source without a title is labelled from its host", () => {
  const ledger = createEvidenceLedger();
  const id = ledger.add({ url: SONY, kind: "retailer", tool: "firecrawl.scrape" });
  const record = ledger.get(id);

  assert.ok(record?.title);
  assert.ok(record?.site);
  assert.ok(record!.title.length > 0);
});
