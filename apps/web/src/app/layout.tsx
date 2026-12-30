import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Inter, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

/**
 * Three families, each with one job.
 *
 * Inter carries the interface. This product is read at 11–13px in dense
 * tables for most of its working life, and Inter's tall x-height and open
 * apertures stay legible there where a tighter grotesk closes up. Its
 * tabular figures are what let a column of numbers line up.
 *
 * Plus Jakarta Sans carries headings only. It is a touch warmer and more
 * geometric, which gives a page a voice without costing anything at small
 * sizes, since it is never used at small sizes.
 *
 * JetBrains Mono carries whatever is compared rather than read — SKU codes,
 * formulas, section eyebrows. It was drawn for exactly this: telling 0 from
 * O and 1 from l at a glance, which matters when the string is a part number
 * somebody will retype.
 */
const sans = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-sans-face",
});

const display = Plus_Jakarta_Sans({
  subsets: ["latin"],
  display: "swap",
  weight: ["600", "700"],
  variable: "--font-display-face",
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-mono-face",
});

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://aiinventoryintelligence.in";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Predixa — Know what to stock. Where to stock. When to reorder.",
    template: "%s | Predixa",
  },
  description:
    "Turn scattered inventory, sales, warehouse, and purchase-order data into evidence-backed inventory decisions for Indian D2C and ecommerce brands.",
  openGraph: {
    type: "website",
    locale: "en_IN",
    siteName: "Predixa",
    title: "Predixa",
    description:
      "Know what to stock. Where to stock. When to reorder. Evidence-backed inventory decision intelligence for Indian D2C and ecommerce.",
  },
};

/**
 * viewport-fit=cover lets the page paint under the notch and home indicator on
 * a modern phone; the safe-area insets below keep real content out of them.
 * maximumScale is deliberately left alone — capping zoom locks out anyone who
 * needs to magnify the page.
 */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  /* The phone's address bar takes this colour, so it has to be the page's own
     ground (--background). It was still the old dark navy, which put a black
     bar above a light page and, with viewport-fit=cover, a black band under
     the home indicator too. */
  themeColor: "#F4F5FB",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html
      lang="en"
      // globals.css sets `scroll-behavior: smooth`, which Next otherwise
      // applies to route changes too: moving between pages animated the
      // scroll back to the top instead of landing there, so a new page
      // appeared to drift. This opts the anchor behaviour in and leaves
      // navigation instant.
      data-scroll-behavior="smooth"
      className={`${sans.variable} ${display.variable} ${mono.variable}`}
    >
      <body className="min-h-screen bg-(--background) font-sans text-(--foreground) antialiased">
        {children}
      </body>
    </html>
  );
}
