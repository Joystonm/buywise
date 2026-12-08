/**
 * The AIsa kill switch.
 *
 * AIsa calls cost money, so the deployment must be able to refuse them
 * outright. The check happens before anything is sent: a disabled deployment
 * contacts no upstream service and is charged nothing.
 *
 * This test never touches the network — the call is refused before a request
 * would be made, and the endpoint it names is one that would otherwise cost
 * credit.
 */

import assert from "node:assert/strict";
import { test } from "node:test";

import { AIsaDisabledError, aisaRequest } from "../lib/aisa.js";
import { env } from "../lib/env.js";

test("a disabled AIsa refuses every call before any request is made", async () => {
  const previous = process.env.AISA_ENABLED;
  process.env.AISA_ENABLED = "false";

  try {
    await assert.rejects(
      () =>
        aisaRequest("/apis/v1/firecrawl/scrape", {
          body: { url: "https://example.com/product", proxy: "basic" },
        }),
      (error: unknown) => {
        assert.ok(error instanceof AIsaDisabledError, "the refusal is a typed error");
        assert.match((error as Error).message, /switched off/i);
        assert.match((error as Error).message, /charged/i);
        return true;
      },
    );
  } finally {
    if (previous === undefined) delete process.env.AISA_ENABLED;
    else process.env.AISA_ENABLED = previous;
  }
});

test("the switch is on unless it is explicitly turned off", () => {
  const previous = process.env.AISA_ENABLED;

  try {
    delete process.env.AISA_ENABLED;
    assert.equal(env.aisaEnabled, true);

    process.env.AISA_ENABLED = "false";
    assert.equal(env.aisaEnabled, false);

    process.env.AISA_ENABLED = "FALSE";
    assert.equal(env.aisaEnabled, false);

    process.env.AISA_ENABLED = "true";
    assert.equal(env.aisaEnabled, true);
  } finally {
    if (previous === undefined) delete process.env.AISA_ENABLED;
    else process.env.AISA_ENABLED = previous;
  }
});
