import { verdictTone } from "@/lib/verdicts";
import { cn } from "@/lib/utils";

/**
 * The verdict badge.
 *
 * The one place a colour carries meaning, so it is always paired with the
 * word itself — never colour alone.
 */
export function VerdictBadge({
  verdict,
  size = "default",
  className,
}: {
  verdict: string | null | undefined;
  size?: "default" | "large";
  className?: string;
}) {
  const tone = verdictTone(verdict);

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full font-medium ring-1 ring-inset",
        size === "large" ? "px-3 py-1 text-sm" : "px-2.5 py-0.5 text-xs",
        tone.badge,
        className,
      )}
    >
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {tone.label}
    </span>
  );
}
