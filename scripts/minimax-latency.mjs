/**
 * A latency probe for MiniMax.
 *
 * The research run has to finish inside three minutes, and the Decision
 * Agent's turn is the one piece of it that is pure model time. This measures
 * how long each MiniMax model takes to turn a run's findings into the final
 * report, so the phase budgets can be set from a measurement rather than a
 * guess.
 *
 * It reads MINIMAX_API_KEY from the environment (.env is loaded by
 * --env-file) and never prints it.
 *
 *   node --env-file=.env scripts/minimax-latency.mjs
 */

const BASE = process.env.MINIMAX_BASE_URL ?? "https://api.minimax.io/v1";
const KEY = process.env.MINIMAX_API_KEY;

if (!KEY) {
  console.error("MINIMAX_API_KEY is not set.");
  process.exit(1);
}

/** A findings payload of about the size the Decision Agent really receives. */
const findings = {
  product: {
    canonicalName: "Drogo Aura Ergonomic Gaming Chair with Premium PU Leather Fabric",
    brand: "Drogo",
    model: "Aura",
    category: "gaming chair",
    specs: Array.from({ length: 22 }, (_, index) => ({
      label: `Specification ${index + 1}`,
      value: "Some value stated on the product page",
    })),
  },
  prices: {
    offers: Array.from({ length: 6 }, (_, index) => ({
      retailer: `Retailer ${index + 1}`,
      price: 14999 + index * 500,
      currency: "INR",
      availability: "In stock",
      verified: true,
      matchConfidence: 0.8,
      sourceIds: [`src_${index}`],
    })),
  },
  reviews: {
    themes: Array.from({ length: 7 }, (_, index) => ({
      theme: `Recurring theme ${index + 1}`,
      sentiment: "negative",
      mentions: 12,
      quotes: [{ quote: "Something an owner said.", sourceId: `src_${index}` }],
      sourceIds: [`src_${index}`],
    })),
  },
  reality: {
    claims: Array.from({ length: 6 }, (_, index) => ({
      claim: `A marketing claim ${index + 1}`,
      verdict: "partly-supported",
      evidence: [{ finding: "A measurement.", sourceIds: [`src_${index}`] }],
      sourceIds: [`src_${index}`],
    })),
  },
  alternatives: {
    alternatives: Array.from({ length: 5 }, (_, index) => ({
      name: `Alternative ${index + 1}`,
      reason: "It does the same job.",
      tradeoff: "You give up the footrest.",
      price: 12000,
      currency: "INR",
      sourceIds: [`src_${index}`],
    })),
  },
};

const digest = Array.from({ length: 30 }, (_, index) => ({
  id: `src_${index}`,
  title: `Source title ${index + 1}`,
  site: "Example",
  url: `https://example.com/page/${index + 1}`,
}));

const prompt = [
  "Decide whether this product is worth buying right now.",
  "",
  "Findings from the research agents:",
  "",
  JSON.stringify(findings, null, 2),
  "",
  "The sources those findings came from, with the ids you should cite:",
  "",
  JSON.stringify(digest, null, 2),
  "",
  "Give the verdict, the headline, the pros and cons, the risks, the price story, what the buyer should do next, and what could not be established. Cite the source ids above.",
].join("\n");

/** The shape the Decision Agent has to return. */
const schema = {
  type: "object",
  properties: {
    verdict: { type: "string" },
    confidence: { type: "string" },
    headline: { type: "string" },
    pros: { type: "array", items: { type: "string" } },
    cons: { type: "array", items: { type: "string" } },
    risks: { type: "array", items: { type: "string" } },
    priceStory: { type: "string" },
    nextSteps: { type: "array", items: { type: "string" } },
    gaps: { type: "array", items: { type: "string" } },
  },
  required: [
    "verdict",
    "confidence",
    "headline",
    "pros",
    "cons",
    "risks",
    "priceStory",
    "nextSteps",
    "gaps",
  ],
};

async function probe(model, label, extra = {}) {
  const started = Date.now();

  const response = await fetch(`${BASE}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: "system",
          content:
            "You are a buying advisor. Answer with a single JSON object matching the schema. No prose.",
        },
        { role: "user", content: prompt },
      ],
      response_format: { type: "json_object" },
      max_tokens: 8000,
      ...extra,
    }),
  });

  const body = await response.text();
  const elapsed = Date.now() - started;

  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    parsed = null;
  }

  const content = parsed?.choices?.[0]?.message?.content ?? "";
  const usage = parsed?.usage;

  console.log(
    `${label.padEnd(34)} ${String(elapsed).padStart(7)} ms   ` +
      `status=${response.status}   ` +
      `chars=${String(content.length).padStart(5)}   ` +
      `usage=${usage ? JSON.stringify(usage) : "n/a"}`,
  );

  if (!response.ok) console.log(`   body: ${body.slice(0, 300)}`);

  return elapsed;
}

console.log(`endpoint: ${BASE}`);
console.log(`input: ${prompt.length} characters\n`);

const fast = process.env.MINIMAX_FAST_MODEL ?? "MiniMax-M3.1-Flash";
const reasoning = process.env.MINIMAX_REASONING_MODEL ?? "MiniMax-M4";

await probe(fast, `${fast} (default)`);
await probe(fast, `${fast} effort=low`, { reasoning_effort: "low" });
await probe(reasoning, `${reasoning} (default)`);
await probe(reasoning, `${reasoning} effort=low`, { reasoning_effort: "low" });
await probe(reasoning, `${reasoning} effort=minimal`, { reasoning_effort: "minimal" });
