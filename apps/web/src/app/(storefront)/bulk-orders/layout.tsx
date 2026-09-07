import type { Metadata } from "next";
import { SHOP } from "@/config/shop";

/**
 * The page itself is a client component (it submits the bulk-enquiry form),
 * and a client component cannot export `metadata`. A layout can, so the
 * title and description live here.
 */
export const metadata: Metadata = {
  title: "Bulk orders",
  description: `Get competitive pricing for bulk hardware, construction supplies and recurring requirements from ${SHOP.name} — for contractors, builders, interior designers and businesses.`,
};

export default function BulkOrdersLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
