import type { Metadata, Viewport } from "next";
import { Providers } from "@/components/providers";
import { SHOP } from "@/config/shop";
import { StructuredData } from "@/components/structured-data";
import "./globals.css";

export const metadata: Metadata = {
  // TODO: set this to the real domain once it is registered. It only affects
  // how absolute URLs are built for social previews, not how the site renders.
  metadataBase: new URL("https://shreelaxmihardware.shop"),
  title: {
    default: `${SHOP.name} — ${SHOP.tagline}`,
    template: `%s · ${SHOP.shortName}`,
  },
  description: SHOP.description,
  keywords: [
    "sanitary hardware shop",
    "CPVC UPVC pipe dealer",
    "paint and putty shop",
    "water tank dealer",
    "FRP manhole cover",
    "tile adhesive grout",
    SHOP.name,
  ],
  openGraph: {
    type: "website",
    locale: "en_IN",
    siteName: SHOP.name,
    title: `${SHOP.name} — ${SHOP.tagline}`,
    description: SHOP.description,
  },
  // No imagery on the site, so a large-image card would render an empty box.
  twitter: { card: "summary" },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#14130f" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning is required and correct here: next-themes writes
    // the class on <html> before React hydrates, which is exactly what prevents
    // a flash of the wrong theme.
    <html
      lang="en-IN"
      suppressHydrationWarning
    >
      <body className="min-h-dvh antialiased">
        {/* First tab stop on every page — keyboard users should not have to
            traverse the nav to reach content. */}
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-[--radius-sm] focus:bg-accent focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-accent-foreground"
        >
          Skip to content
        </a>
        <StructuredData />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
