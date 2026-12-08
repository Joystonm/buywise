import Link from "next/link";
import type { ReactNode } from "react";

import { ThemeToggle } from "./theme-toggle";

/**
 * The site header.
 *
 * One row, one border, nothing floating. The wordmark is the only piece of
 * decoration on the page.
 */
export function SiteHeader({ children }: { readonly children?: ReactNode }) {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-5 sm:px-8">
        <Link
          href="/"
          className="group flex items-center gap-2 text-[15px] font-medium tracking-[-0.01em]"
        >
          <span
            aria-hidden
            className="size-2 rounded-full bg-brand transition-transform duration-300 group-hover:scale-125"
          />
          <span>BuyWise</span>
        </Link>

        <nav className="hidden items-center gap-1 text-sm text-muted-foreground sm:flex">
          <Link
            href="/history"
            className="rounded-md px-2.5 py-1.5 transition-colors hover:text-foreground"
          >
            Research history
          </Link>
        </nav>

        <div className="ml-auto flex items-center gap-2">
          {children}
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
