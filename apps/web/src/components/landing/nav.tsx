"use client";

import { AnimatePresence, motion, useMotionValueEvent, useScroll } from "framer-motion";
import { Menu, MessageCircle, Phone, X } from "lucide-react";
import { useState } from "react";
import { ThemeToggle, buttonVariants } from "@/components/ui";
import { SHOP, formatPhone, telHref } from "@/config/shop";
import { Wordmark } from "@/components/landing/wordmark";
import { NAV_LINKS } from "@/data/landing";
import { cn } from "@/lib/utils";

const NAV_ENQUIRY = "Hello, I would like to enquire about material availability and rates.";

/**
 * The header is transparent over the hero and condenses into a floating glass
 * pill once you scroll past it. That transition — rather than a header that is
 * always chrome — is what keeps the first viewport feeling like a product shot.
 */
export function Nav() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const { scrollY } = useScroll();

  useMotionValueEvent(scrollY, "change", (y) => setScrolled(y > 24));

  return (
    <>
      <header
        className={cn(
          "fixed inset-x-0 top-0 z-50 transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]",
          scrolled ? "py-3" : "py-5",
        )}
      >
        <div className="container-page">
          <div
            className={cn(
              "flex items-center justify-between transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]",
              scrolled
                ? "glass rounded-full px-4 py-2.5 shadow-[var(--shadow-soft)]"
                : "rounded-full border border-transparent px-0 py-2",
            )}
          >
            <a href="#top" aria-label={`${SHOP.name} home`}>
              <Wordmark />
            </a>

            <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  className="rounded-full px-4 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  {link.label}
                </a>
              ))}
            </nav>

            <div className="flex items-center gap-2">
              <ThemeToggle />
              <a
                href={`https://wa.me/${SHOP.whatsapp}?text=${encodeURIComponent(NAV_ENQUIRY)}`}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  buttonVariants({ size: "sm" }),
                  "hidden bg-[#25D366] text-black hover:bg-[#1eb855] sm:inline-flex",
                )}
              >
                <MessageCircle aria-hidden />
                WhatsApp
              </a>
              <button
                type="button"
                onClick={() => setOpen((v) => !v)}
                aria-expanded={open}
                aria-controls="mobile-nav"
                aria-label={open ? "Close menu" : "Open menu"}
                className="grid size-10 place-items-center rounded-[--radius-sm] border border-border md:hidden"
              >
                {open ? <X className="size-4" /> : <Menu className="size-4" />}
              </button>
            </div>
          </div>
        </div>
      </header>

      <AnimatePresence>
        {open && (
          <motion.div
            id="mobile-nav"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
            className="fixed inset-x-0 top-[76px] z-40 md:hidden"
          >
            <div className="container-page">
              <div className="glass rounded-[--radius-lg] p-3 shadow-[var(--shadow-lifted)]">
                <nav aria-label="Mobile" className="flex flex-col">
                  {NAV_LINKS.map((link) => (
                    <a
                      key={link.href}
                      href={link.href}
                      onClick={() => setOpen(false)}
                      className="rounded-[--radius-sm] px-4 py-3 text-sm font-medium transition-colors hover:bg-muted"
                    >
                      {link.label}
                    </a>
                  ))}
                  <div className="mt-2 grid gap-2 border-t border-border pt-3">
                    <a
                      href={`https://wa.me/${SHOP.whatsapp}?text=${encodeURIComponent(NAV_ENQUIRY)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={cn(
                        buttonVariants({ size: "sm" }),
                        "bg-[#25D366] text-black hover:bg-[#1eb855]",
                      )}
                    >
                      <MessageCircle aria-hidden />
                      WhatsApp us
                    </a>
                    <a
                      href={telHref(SHOP.phones[0])}
                      className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                    >
                      <Phone aria-hidden />
                      {formatPhone(SHOP.phones[0])}
                    </a>
                  </div>
                </nav>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
