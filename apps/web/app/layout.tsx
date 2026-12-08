import type { Metadata } from "next";
import { Geist, Geist_Mono, Newsreader } from "next/font/google";
import type { ReactNode } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import "./globals.css";

const sans = Geist({
  variable: "--font-sans",
  subsets: ["latin"],
  weight: "variable",
  display: "swap",
});

const mono = Geist_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  weight: "variable",
  display: "swap",
});

const display = Newsreader({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["300", "400", "500"],
  style: ["normal", "italic"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "BuyWise — know what to buy, and why",
    template: "%s · BuyWise",
  },
  description:
    "Paste a product link. BuyWise researches it across the web — prices at other retailers, what owners actually report, whether the claims hold up, and genuine alternatives — and tells you whether to buy.",
  openGraph: {
    title: "BuyWise — know what to buy, and why",
    description:
      "Research any product across the web and get an evidence-backed buying recommendation.",
    type: "website",
  },
};

/**
 * Apply the saved theme before the first paint.
 *
 * Light is the default, so this only ever switches to dark when the reader
 * asked for it. Doing it in a script rather than in an effect keeps the page
 * from flashing light on the way to dark.
 */
const themeScript = `
(function () {
  try {
    var stored = window.localStorage.getItem("buywise-theme");
    if (stored === "dark" || stored === "light") {
      document.documentElement.setAttribute("data-theme", stored);
    }
  } catch (error) {
    // A browser that blocks local storage still gets the light default.
  }
})();
`;

export default function RootLayout({ children }: { readonly children: ReactNode }) {
  return (
    <html lang="en" className={cn(sans.variable, mono.variable, display.variable)} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <TooltipProvider>{children}</TooltipProvider>
      </body>
    </html>
  );
}
