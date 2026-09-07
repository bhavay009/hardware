import type { Metadata } from "next";

/**
 * The page itself is a client component (it reads search params for filters),
 * and a client component cannot export `metadata`. A layout can, so the title
 * and description live here.
 */
export const metadata: Metadata = {
  title: "All products",
  description:
    "Browse pipes and fittings, sanitaryware, paints, putty, tile adhesive, water tanks, manhole covers and hardware. Add what you need to a list and send it on WhatsApp for a rate.",
};

export default function ProductsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
