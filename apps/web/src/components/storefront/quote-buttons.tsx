"use client";

import { MessageCircle, Mail, Phone, Copy, Check } from "lucide-react";
import { useState } from "react";
import { buttonVariants } from "@/components/ui";
import { cn } from "@/lib/utils";
import { SHOP, emailEnabled, formatPhone, telHref } from "@/config/shop";
import {
  buildQuoteMessage,
  emailQuoteUrl,
  whatsappQuoteUrl,
  type QuoteRequest,
} from "@/lib/quote";

/**
 * The "get a price" control.
 *
 * A hardware shop's real quoting channel is WhatsApp, so that is the primary
 * action — and it is a plain link, not a JS handler. No API round trip, so it
 * keeps working even if the backend is down. Email appears only when an address
 * is configured, and the phone number is always shown because some customers
 * will simply call.
 */

interface QuoteButtonsProps {
  request: QuoteRequest;
  size?: "sm" | "md" | "lg";
  /** Stack vertically in narrow containers like the cart drawer. */
  stack?: boolean;
  /** Offer "Copy". Useful on the full list, noise on a single product tile. */
  allowCopy?: boolean;
  className?: string;
}

/** WhatsApp brand green, kept literal — it is a brand mark, not a theme colour. */
const WHATSAPP = "bg-[#25D366] text-black hover:bg-[#1eb855] hover:-translate-y-0.5";

export function QuoteButtons({
  request,
  size = "md",
  stack = false,
  allowCopy = false,
  className,
}: QuoteButtonsProps) {
  const [copied, setCopied] = useState(false);

  async function copyMessage() {
    try {
      await navigator.clipboard.writeText(buildQuoteMessage(request));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard access is denied on insecure origins and in some in-app
      // browsers. Failing quietly is right — WhatsApp is the primary path and
      // is unaffected.
    }
  }

  if (request.lines.length === 0) {
    return (
      <div className={className}>
        <span className={cn(buttonVariants({ variant: "outline", size }), "opacity-60")}>
          Add items to request a quote
        </span>
      </div>
    );
  }

  return (
    <div className={className}>
      <div className={stack ? "flex flex-col gap-2" : "flex flex-wrap items-center gap-2"}>
        <a
          href={whatsappQuoteUrl(request)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Request a quotation on WhatsApp"
          className={cn(buttonVariants({ size }), WHATSAPP, stack && "w-full")}
        >
          <MessageCircle aria-hidden />
          Quote on WhatsApp
        </a>

        {emailEnabled && (
          <a
            href={emailQuoteUrl(request)}
            aria-label="Request a quotation by email"
            className={cn(buttonVariants({ variant: "outline", size }), stack && "w-full")}
          >
            <Mail aria-hidden />
            Email us
          </a>
        )}

        <a
          href={telHref(SHOP.phones[0])}
          aria-label={`Call ${formatPhone(SHOP.phones[0])}`}
          className={cn(buttonVariants({ variant: "ghost", size }), stack && "w-full")}
        >
          <Phone aria-hidden />
          {formatPhone(SHOP.phones[0])}
        </a>

        {allowCopy && (
          <button
            type="button"
            onClick={copyMessage}
            className={cn(buttonVariants({ variant: "ghost", size }), stack && "w-full")}
          >
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
            {copied ? "Copied" : "Copy list"}
          </button>
        )}
      </div>

      <p className="mt-2 text-xs text-muted-foreground">
        Opens WhatsApp with your item list already written out — just press send.
      </p>
    </div>
  );
}
