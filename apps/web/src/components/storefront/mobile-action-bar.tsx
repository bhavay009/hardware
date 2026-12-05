"use client";

import Link from "next/link";
import { ClipboardList, Grid2X2, Home, MessageCircle } from "lucide-react";
import { SHOP } from "@/config/shop";
import { enquiryItemCount, useEnquiryStore } from "@/stores/enquiry-store";

const ENQUIRY = "Hello, I would like to enquire about material availability and rates.";

/** Persistent, thumb-friendly navigation for the mobile storefront. */
export function MobileActionBar() {
  const lines = useEnquiryStore((state) => state.lines);
  const ready = useEnquiryStore((state) => state.ready);
  const itemCount = ready ? enquiryItemCount(lines) : 0;

  const itemClass =
    "relative flex h-14 flex-col items-center justify-center gap-0.5 text-muted-foreground transition-colors active:bg-muted";

  return (
    <nav
      aria-label="Mobile storefront"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur lg:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <div className="grid grid-cols-4">
        <Link href="/" className={itemClass}>
          <Home className="size-5" aria-hidden />
          <span className="text-2xs font-semibold">Home</span>
        </Link>
        <Link href="/categories" className={itemClass}>
          <Grid2X2 className="size-5" aria-hidden />
          <span className="text-2xs font-semibold">Categories</span>
        </Link>
        <Link href="/list" className={itemClass}>
          <ClipboardList className="size-5" aria-hidden />
          <span className="text-2xs font-semibold">Your list</span>
          {itemCount > 0 && (
            <span className="absolute right-[calc(50%-1.15rem)] top-1 grid min-w-4 place-items-center rounded-full bg-foreground px-1 text-[0.625rem] font-bold text-background tabular-nums">
              {itemCount}
            </span>
          )}
        </Link>
        <a
          href={`https://wa.me/${SHOP.whatsapp}?text=${encodeURIComponent(ENQUIRY)}`}
          target="_blank"
          rel="noopener noreferrer"
          className={itemClass}
        >
          <MessageCircle className="size-5" aria-hidden />
          <span className="text-2xs font-semibold">WhatsApp</span>
        </a>
      </div>
    </nav>
  );
}
