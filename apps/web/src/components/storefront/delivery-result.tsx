"use client";

import { CheckCircle2, MessageCircle, Phone, XCircle } from "lucide-react";
import { SHOP, formatPhone, telHref } from "@/config/shop";
import { formatPaise } from "@/lib/utils";
import type { DeliveryCheckResult } from "@/lib/types";

/**
 * The result of a pincode delivery check, shared by the Quote Builder's
 * inline pincode field and the standalone /delivery page.
 *
 * The `DeliveryArea` table starts empty — no pincodes are seeded until the
 * shop owner adds real serviceable areas via the admin panel. So "unavailable"
 * is the honest default for every pincode today, and that state must never
 * read as a dead end: it always offers a WhatsApp/call fallback, because the
 * shop may still be able to help even where nothing is configured yet.
 */
export function DeliveryResult({ result }: { result: DeliveryCheckResult }) {
  if (result.available) {
    const charge = result.area?.deliveryChargePaise ?? 0;
    return (
      <div className="flex items-start gap-2 rounded-[--radius-sm] border border-border bg-[color-mix(in_oklch,var(--color-success)_8%,transparent)] px-3.5 py-2.5">
        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[--color-success]" aria-hidden />
        <p className="text-sm font-medium">
          Delivery available
          {result.area?.label ? ` — ${result.area.label}` : ""}
          {charge > 0 ? (
            <span className="block font-normal text-muted-foreground">
              Delivery charge: {formatPaise(charge)}
            </span>
          ) : (
            <span className="block font-normal text-muted-foreground">Free delivery</span>
          )}
        </p>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-2 rounded-[--radius-sm] border border-border bg-surface-sunken px-3.5 py-2.5">
      <XCircle className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div className="text-sm">
        <p className="font-medium">Delivery currently unavailable in this area.</p>
        <p className="mt-1 text-muted-foreground">
          Not seeing your area? Message us — we may still be able to help.
        </p>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
          <a
            href={`https://wa.me/${SHOP.whatsapp}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-accent-text hover:underline"
          >
            <MessageCircle className="size-3.5" aria-hidden />
            WhatsApp us
          </a>
          <a
            href={telHref(SHOP.phones[0])}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-accent-text hover:underline"
          >
            <Phone className="size-3.5" aria-hidden />
            {formatPhone(SHOP.phones[0])}
          </a>
        </div>
      </div>
    </div>
  );
}
