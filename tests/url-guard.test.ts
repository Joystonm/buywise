/**
 * URL guard tests.
 *
 * BuyWise forwards a user's product link to a third-party retrieval service,
 * so the guard has to refuse anything that points at internal infrastructure
 * — otherwise the app becomes a proxy for probing a private network. It also
 * has to refuse links that would waste a paid call or produce a confusing
 * error.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { detectRetailer, validateProductUrl } from "../lib/url-guard.js";

function reasonFor(url: string): string {
  const result = validateProductUrl(url);
  assert.equal(result.ok, false, `expected ${url} to be refused`);
  return (result as { ok: false; reason: string }).reason;
}

test("a normal retailer link is accepted and normalized", () => {
  const result = validateProductUrl(
    "https://electronics.sony.com/audio/headphones/headband/p/wh1000xm5-b",
  );
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.normalized, "https://electronics.sony.com/audio/headphones/headband/p/wh1000xm5-b");
    assert.equal(result.url.protocol, "https:");
  }
});

test("a bare host is accepted and given https", () => {
  const result = validateProductUrl("www.bestbuy.com/product/sony-wh-1000xm5");
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.ok(result.normalized.startsWith("https://www.bestbuy.com/"));
  }
});

test("the fragment is dropped and the query kept", () => {
  const result = validateProductUrl("https://www.amazon.com/dp/B09XS7JWHH?variant=xyz#reviews");
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.ok(result.normalized.includes("variant=xyz"));
    assert.ok(!result.normalized.includes("#"));
  }
});

test("loopback and private addresses are refused", () => {
  assert.match(reasonFor("http://127.0.0.1/admin"), /private or local/i);
  assert.match(reasonFor("http://localhost:8080/"), /private or local|hostname/i);
  assert.match(reasonFor("http://10.0.0.5/"), /private or local/i);
  assert.match(reasonFor("http://192.168.1.1/"), /private or local/i);
  assert.match(reasonFor("http://172.16.0.1/"), /private or local/i);
  assert.match(reasonFor("http://169.254.169.254/latest/meta-data/"), /private or local/i);
  assert.match(reasonFor("http://100.64.0.1/"), /private or local/i);
  assert.match(reasonFor("http://[::1]/"), /private or local/i);
  assert.match(reasonFor("http://[fe80::1]/"), /private or local/i);
});

test("internal hostnames are refused", () => {
  assert.match(reasonFor("http://metadata.google.internal/"), /hostname/i);
  assert.match(reasonFor("http://something.local/"), /hostname/i);
  assert.match(reasonFor("http://printer.lan/"), /hostname/i);
  assert.match(reasonFor("http://wiki.intranet/"), /hostname/i);
});

test("non-http schemes are refused", () => {
  assert.match(reasonFor("file:///etc/passwd"), /http and https/i);
  assert.match(reasonFor("ftp://example.com/file"), /http and https/i);
  assert.match(reasonFor("javascript:alert(1)"), /http and https/i);
  assert.match(reasonFor("data:text/html,<h1>x"), /http and https/i);
});

test("embedded credentials are refused", () => {
  assert.match(reasonFor("https://user:pass@example.com/product"), /credentials/i);
});

test("non-standard ports are refused", () => {
  assert.match(reasonFor("https://example.com:8443/product"), /port/i);
});

test("an empty or nonsensical link is refused with a readable reason", () => {
  assert.match(reasonFor(""), /enter a product link/i);
  assert.match(reasonFor("   "), /enter a product link/i);
  // A single-label host is not a public DNS name; it would spend a paid
  // upstream call on a hostname that cannot exist.
  assert.match(reasonFor("not-a-url"), /product link/i);
  assert.match(reasonFor("not-a-url/product/1"), /product link/i);
});

test("an over-long link is refused", () => {
  const long = `https://example.com/${"a".repeat(3000)}`;
  assert.match(reasonFor(long), /too long/i);
});

test("detectRetailer recognises the well-known shops", () => {
  assert.equal(detectRetailer("amazon.com"), "Amazon");
  assert.equal(detectRetailer("www.amazon.co.uk"), "Amazon");
  assert.equal(detectRetailer("bestbuy.com"), "Best Buy");
  assert.equal(detectRetailer("electronics.sony.com"), "Sony");
  assert.equal(detectRetailer("some-random-shop.example"), null);
});
