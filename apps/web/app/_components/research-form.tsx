"use client";

import { ArrowRightIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { startRun } from "@/lib/api";

/**
 * The landing form.
 *
 * A product link is the only input BuyWise needs, so it is the only input on
 * the page. The field is large because it is the primary interaction, and
 * the button sits inside it because there is nothing else to press.
 */
export function ResearchForm() {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmed = url.trim();
    if (trimmed === "") {
      setError("Paste a product link to research.");
      return;
    }

    setError(null);
    setPending(true);

    try {
      const result = await startRun(trimmed);
      router.push(`/research/${result.runId}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The research could not be started.");
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="w-full">
      <div
        className="group flex items-center gap-2 rounded-xl border border-border bg-card p-1.5 pl-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-colors focus-within:border-ring"
      >
        <label htmlFor="product-url" className="sr-only">
          Product link
        </label>
        <input
          id="product-url"
          name="productUrl"
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="https://www.amazon.com/dp/…"
          value={url}
          onChange={(event) => {
            setUrl(event.target.value);
            if (error) setError(null);
          }}
          disabled={pending}
          className="min-w-0 flex-1 bg-transparent py-2 text-[15px] text-foreground outline-none placeholder:text-muted-foreground/70 disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={pending}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {pending ? "Starting…" : "Research"}
          <ArrowRightIcon className="size-4" aria-hidden />
        </button>
      </div>

      <div className="mt-3 min-h-5 text-sm">
        {error ? (
          <p className="text-destructive">{error}</p>
        ) : (
          <p className="text-muted-foreground">
            Any retailer link works — Amazon, Flipkart, Walmart, a brand&apos;s own store. A
            research run usually takes a couple of minutes.
          </p>
        )}
      </div>
    </form>
  );
}
