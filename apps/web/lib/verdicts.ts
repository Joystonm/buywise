/**
 * Verdicts.
 *
 * The five possible recommendations, and how each one reads. The colour is
 * the only place in the product where a hue carries meaning, so it is defined
 * once here and used everywhere.
 */

export type BuyingVerdict =
  | "buy"
  | "buy_with_caution"
  | "wait"
  | "skip"
  | "insufficient_evidence";

export type VerdictTone = {
  /** The word shown on the badge. */
  label: string;
  /** One line explaining what the verdict means. */
  meaning: string;
  /** Tailwind classes for the badge. */
  badge: string;
  /** Tailwind classes for the accent bar and heading. */
  accent: string;
};

export const VERDICTS: Record<BuyingVerdict, VerdictTone> = {
  buy: {
    label: "Buy",
    meaning: "The evidence supports buying this now.",
    badge: "bg-verdict-buy/10 text-verdict-buy ring-verdict-buy/25",
    accent: "text-verdict-buy",
  },
  buy_with_caution: {
    label: "Buy with caution",
    meaning: "It is a reasonable buy, with a specific reservation worth knowing.",
    badge: "bg-verdict-caution/12 text-verdict-caution ring-verdict-caution/25",
    accent: "text-verdict-caution",
  },
  wait: {
    label: "Wait",
    meaning: "The price or the evidence is likely to improve.",
    badge: "bg-verdict-wait/10 text-verdict-wait ring-verdict-wait/25",
    accent: "text-verdict-wait",
  },
  skip: {
    label: "Skip",
    meaning: "The evidence points against buying this.",
    badge: "bg-verdict-skip/10 text-verdict-skip ring-verdict-skip/25",
    accent: "text-verdict-skip",
  },
  insufficient_evidence: {
    label: "Not enough evidence",
    meaning: "There was not enough reachable evidence to make a call.",
    badge: "bg-verdict-unknown/10 text-verdict-unknown ring-verdict-unknown/25",
    accent: "text-verdict-unknown",
  },
};

export function verdictTone(verdict: string | null | undefined): VerdictTone {
  if (verdict && verdict in VERDICTS) {
    return VERDICTS[verdict as BuyingVerdict];
  }
  return VERDICTS.insufficient_evidence;
}
