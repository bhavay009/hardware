"use client";

import { useEffect } from "react";
import { MessageCircle, Phone, RefreshCw } from "lucide-react";
import { buttonVariants } from "@/components/ui";
import { SHOP, formatPhone, telHref } from "@/config/shop";
import { cn } from "@/lib/utils";

/**
 * Storefront error boundary.
 *
 * Without this, an unreachable catalogue API produces a bare "Internal Server
 * Error" page — which for a shop is worse than useless: the customer assumes the
 * business is defunct and leaves. Here they still get the phone number and the
 * WhatsApp button, which are the two things that work whatever the API is doing.
 *
 * Deliberately does not show the underlying error text. A stack trace tells a
 * customer nothing and can leak internals.
 */

const ENQUIRY = "Hello, I would like to enquire about material availability and rates.";

export default function StorefrontError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Server-side digest only; the message itself stays out of the console in
    // production builds.
    console.error("Storefront error", error.digest ?? error.message);
  }, [error]);

  return (
    <div className="container-page py-20">
      <div className="mx-auto max-w-lg text-center">
        <p className="font-display text-sm font-bold uppercase tracking-[0.14em] text-accent-text">
          Something went wrong
        </p>
        <h1 className="mt-3 font-display text-2xl font-bold sm:text-3xl">
          We could not load this page just now
        </h1>
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
          Please try again in a moment. If you need something urgently, message or
          call us — we will sort it out straight away.
        </p>

        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <a
            href={`https://wa.me/${SHOP.whatsapp}?text=${encodeURIComponent(ENQUIRY)}`}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              buttonVariants({ size: "lg" }),
              "w-full bg-[#25D366] text-black hover:bg-[#1eb855] sm:w-auto",
            )}
          >
            <MessageCircle aria-hidden />
            WhatsApp us
          </a>
          <a
            href={telHref(SHOP.phones[0])}
            className={cn(buttonVariants({ variant: "outline", size: "lg" }), "w-full sm:w-auto")}
          >
            <Phone aria-hidden />
            {formatPhone(SHOP.phones[0])}
          </a>
        </div>

        <button
          type="button"
          onClick={reset}
          className="mt-6 inline-flex items-center gap-2 text-sm text-muted-foreground underline-offset-4 hover:text-accent hover:underline"
        >
          <RefreshCw className="size-4" aria-hidden />
          Try again
        </button>
      </div>
    </div>
  );
}
