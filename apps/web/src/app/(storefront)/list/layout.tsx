import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Your quotation request",
  description:
    "Review the items you need, add your details and submit a quote request. We reply with rates, GST and availability.",
  // A personal working list has no business appearing in search results.
  robots: { index: false, follow: true },
};

export default function ListLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
