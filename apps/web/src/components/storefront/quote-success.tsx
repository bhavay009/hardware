"use client";

import { CheckCircle2, MessageCircle, Printer } from "lucide-react";
import { buttonVariants } from "@/components/ui";
import { cn } from "@/lib/utils";

/**
 * The confirmation state shown after a quote request (or bulk-order enquiry)
 * is submitted successfully. Shared by the Quote Builder (`/list`) and the
 * Bulk Orders page so the "request received + WhatsApp fallback" pattern
 * looks and behaves identically wherever a customer lands on it.
 */
export function QuoteRequestSuccess({
  quotationNumber,
  whatsappHref,
  heading = "QUOTE REQUEST RECEIVED",
  body = "We'll review your requirements and get back to you shortly.",
  secondaryAction,
}: {
  quotationNumber: string;
  whatsappHref: string;
  heading?: string;
  body?: string;
  secondaryAction?: React.ReactNode;
}) {
  return (
    <div className="mx-auto flex max-w-lg flex-col items-center gap-1 rounded-[--radius-lg] border border-border bg-surface px-6 py-14 text-center sm:px-10">
      <CheckCircle2 className="size-12 text-accent" aria-hidden />
      <h1 className="mt-6 font-display text-display-sm font-bold uppercase tracking-tight">
        {heading}
      </h1>
      <p className="mt-4 max-w-sm text-sm leading-relaxed text-muted-foreground sm:text-base">
        {body}
      </p>

      <div className="mt-6 rounded-[--radius-sm] border border-border bg-surface-sunken px-4 py-2.5">
        <p className="font-mono text-2xs uppercase tracking-[0.14em] text-muted-foreground">
          Reference
        </p>
        <p className="mt-0.5 font-mono text-sm font-semibold">{quotationNumber}</p>
      </div>

      <a
        href={whatsappHref}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(
          buttonVariants({ size: "lg" }),
          "mt-8 w-full max-w-xs bg-[#25D366] text-black hover:bg-[#1eb855]",
        )}
      >
        <MessageCircle aria-hidden />
        Complete on WhatsApp →
      </a>

      <p className="mt-3 max-w-sm text-xs leading-relaxed text-muted-foreground">
        Your request is already saved. WhatsApp will open with the order summary; press Send there to complete the handoff.
      </p>

      <button type="button" onClick={() => window.print()} className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
        <Printer className="size-4" /> Save or print order request
      </button>

      {secondaryAction}
    </div>
  );
}
