"use client";

import Link from "next/link";
import { ClipboardList, MessageCircle, Phone } from "lucide-react";
import { SHOP, telHref } from "@/config/shop";
import { useEnquiryStore, enquiryItemCount } from "@/stores/enquiry-store";

/**
 * Fixed bottom action bar — phones only.
 *
 * On a phone the header scrolls away, so the things this site exists for
 * (get a quote, call, or message on WhatsApp) must never be more than a
 * thumb away. "Request quote" is the primary action — it leads, in ink —
 * with Call and WhatsApp as quiet icon columns either side.
 *
 * Every target is 56px tall — comfortably above the 44px minimum, because
 * these are the buttons that matter.
 */

const ENQUIRY = "Hello, I would like to enquire about material availability and rates.";

export function MobileActionBar() {
  const lines = useEnquiryStore((s) => s.lines);
  const listReady = useEnquiryStore((s) => s.ready);
  const itemCount = listReady ? enquiryItemCount(lines) : 0;

  return (
    <div
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background lg:hidden"
      // Sits above the iOS home indicator instead of under it.
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <div className="grid grid-cols-[3.25rem_1fr_3.25rem]">
        <a
          href={telHref(SHOP.phones[0])}
          className="flex h-14 flex-col items-center justify-center gap-0.5 text-muted-foreground transition-colors active:bg-muted"
          aria-label="Call the shop"
        >
          <Phone className="size-5" aria-hidden />
          <span className="text-2xs font-semibold">Call</span>
        </a>

        <Link
          href="/list"
          className="flex h-14 items-center justify-center gap-2 border-x border-border bg-foreground text-background transition-opacity active:opacity-90"
        >
          <ClipboardList className="size-4" aria-hidden />
          <span className="text-xs font-semibold uppercase tracking-[0.1em]">
            Request quote
          </span>
          {itemCount > 0 && (
            <span className="grid min-w-4 place-items-center rounded-full bg-background px-1 text-[0.625rem] font-bold text-foreground tabular-nums">
              {itemCount}
            </span>
          )}
        </Link>

        <a
          href={`https://wa.me/${SHOP.whatsapp}?text=${encodeURIComponent(ENQUIRY)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex h-14 flex-col items-center justify-center gap-0.5 text-muted-foreground transition-colors active:bg-muted"
          aria-label="Message the shop on WhatsApp"
        >
          <MessageCircle className="size-5" aria-hidden />
          <span className="text-2xs font-semibold">WhatsApp</span>
        </a>
      </div>
    </div>
  );
}
