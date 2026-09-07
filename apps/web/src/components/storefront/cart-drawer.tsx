"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { ClipboardList, Trash2, X } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui";
import { QuantityStepper } from "@/components/storefront/catalog";
import { QuoteButtons } from "@/components/storefront/quote-buttons";
import { useEnquiryStore, enquiryItemCount } from "@/stores/enquiry-store";
import { useUiStore } from "@/stores/ui-store";

const EASE = [0.16, 1, 0.3, 1] as const;

/**
 * The enquiry list drawer — formerly the cart drawer.
 *
 * Reads the local list rather than the server cart, so it needs no session and
 * has no loading or error state. The action at the bottom is "send on WhatsApp",
 * not "checkout": this shop quotes, it does not take card payments online.
 */
export function EnquiryDrawer() {
  const open = useUiStore((s) => s.cartOpen);
  const setOpen = useUiStore((s) => s.setCartOpen);
  const lines = useEnquiryStore((s) => s.lines);
  const setQuantity = useEnquiryStore((s) => s.setQuantity);
  const remove = useEnquiryStore((s) => s.remove);
  const clear = useEnquiryStore((s) => s.clear);

  // Escape to close, and lock body scroll while open — without the lock the
  // page behind scrolls under the drawer on iOS, which feels broken.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, setOpen]);

  const count = enquiryItemCount(lines);

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            onClick={() => setOpen(false)}
            aria-hidden
          />

          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-label="Your enquiry list"
            className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-border bg-surface shadow-[var(--shadow-lifted)]"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: 0.4, ease: EASE }}
          >
            <header className="flex items-center justify-between border-b border-border px-5 py-4">
              <h2 className="flex items-center gap-2 font-display text-lg font-semibold">
                <ClipboardList className="size-5" aria-hidden />
                Your list
                {count > 0 && (
                  <span className="text-sm font-normal text-muted-foreground">
                    ({count} {count === 1 ? "item" : "items"})
                  </span>
                )}
              </h2>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close list"
                className="grid size-9 place-items-center rounded-[--radius-sm] transition-colors hover:bg-muted"
              >
                <X className="size-4" />
              </button>
            </header>

            {lines.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
                <ClipboardList className="size-10 text-muted-foreground" aria-hidden />
                <p className="text-sm text-muted-foreground">
                  Your list is empty. Add what you need and send it to us for a rate.
                </p>
                <Link href="/products" onClick={() => setOpen(false)}>
                  <Button size="sm" className="mt-2">
                    Browse products
                  </Button>
                </Link>
              </div>
            ) : (
              <>
                <ul className="flex-1 divide-y divide-border overflow-y-auto px-5">
                  {lines.map((line) => (
                    <li key={line.variantId} className="py-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <Link
                            href={`/products/${line.productSlug}`}
                            onClick={() => setOpen(false)}
                            className="block truncate text-sm font-medium hover:text-accent"
                          >
                            {line.productName}
                          </Link>
                          {line.variantName && (
                            <p className="mt-0.5 text-xs text-muted-foreground">{line.variantName}</p>
                          )}
                          {line.sku && (
                            <p className="mt-0.5 font-mono text-2xs text-muted-foreground">
                              {line.sku}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => remove(line.variantId)}
                          aria-label={`Remove ${line.productName}`}
                          className="grid size-8 shrink-0 place-items-center rounded-[--radius-sm] text-muted-foreground transition-colors hover:bg-muted hover:text-[--color-danger]"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-3">
                        <QuantityStepper
                          value={line.quantity}
                          onChange={(q) => setQuantity(line.variantId, q)}
                          min={1}
                          unit={line.unit}
                        />
                        <span className="text-xs font-medium text-muted-foreground">
                          Rate on request
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>

                <footer className="space-y-4 border-t border-border px-5 py-4">
                  <p className="text-2xs text-muted-foreground">
                    Send the list and we reply with rates, GST and availability. Bulk and
                    contractor rates on request.
                  </p>

                  <QuoteButtons
                    size="md"
                    stack
                    request={{
                      lines: lines.map((l) => ({
                        productName: l.productName,
                        variantName: l.variantName,
                        sku: l.sku,
                        quantity: l.quantity,
                        unit: l.unit,
                      })),
                      source: "website list",
                    }}
                  />

                  <div className="flex items-center justify-between">
                    <Link
                      href="/list"
                      onClick={() => setOpen(false)}
                      className="text-xs text-muted-foreground underline-offset-4 hover:text-accent hover:underline"
                    >
                      Open full list
                    </Link>
                    <button
                      type="button"
                      onClick={clear}
                      className="text-xs text-muted-foreground underline-offset-4 hover:text-[--color-danger] hover:underline"
                    >
                      Clear list
                    </button>
                  </div>
                </footer>
              </>
            )}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
