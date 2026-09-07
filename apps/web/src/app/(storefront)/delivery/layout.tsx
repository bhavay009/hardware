import type { Metadata } from "next";
import { SHOP } from "@/config/shop";

/**
 * The page itself is a client component (it calls the delivery-check
 * mutation), and a client component cannot export `metadata`. A layout can,
 * so the title and description live here.
 */
export const metadata: Metadata = {
  title: "Check delivery",
  description: `Check whether ${SHOP.name} delivers to your pincode, and what it costs.`,
};

export default function DeliveryLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
