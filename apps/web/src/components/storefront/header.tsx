"use client";

import Link from "next/link";
import { AnimatePresence, motion, useMotionValueEvent, useScroll } from "framer-motion";
import { ClipboardList, Menu, X } from "lucide-react";
import { useState } from "react";
import { buttonVariants } from "@/components/ui";
import { Wordmark } from "@/components/landing/wordmark";
import { useEnquiryStore, enquiryItemCount } from "@/stores/enquiry-store";
import { useUiStore } from "@/stores/ui-store";
import { useAuthStore } from "@/stores/auth-store";
import { cn } from "@/lib/utils";

const EASE_OUT_EXPO = [0.16, 1, 0.3, 1] as const;

/**
 * The one navbar for the whole site — home and every storefront page.
 *
 * Editorial and quiet: a wordmark, four links, and two actions. The old
 * three-tier red/gold header (utility strip, search bar, category
 * mega-menu) is gone — category browsing now lives on its own `/categories`
 * page and product search lives on `/products`, so the header's only job is
 * getting a visitor to the right page or straight to a quote.
 *
 * Transparent at the top of the page, solid once scrolled — the header reads
 * as part of the hero on first paint and becomes a fixed instrument once the
 * page moves.
 */

const NAV_LINKS = [
  { href: "/#how-it-works", label: "How it works" },
  { href: "/products", label: "Products" },
  { href: "/categories", label: "Categories" },
  { href: "/about", label: "About" },
] as const;

export function SiteHeader() {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const { scrollY } = useScroll();
  useMotionValueEvent(scrollY, "change", (y) => setScrolled(y > 8));

  const setListOpen = useUiStore((s) => s.setCartOpen);
  const lines = useEnquiryStore((s) => s.lines);
  const listReady = useEnquiryStore((s) => s.ready);
  const itemCount = listReady ? enquiryItemCount(lines) : 0;
  const isAuthed = useAuthStore((s) => s.accessToken !== null);

  function openList() {
    setMenuOpen(false);
    setListOpen(true);
  }

  return (
    <>
      <header
        className={cn(
          "sticky top-0 z-40 border-b transition-colors duration-300",
          scrolled ? "border-border bg-background" : "border-transparent bg-transparent",
        )}
      >
        <div className="container-page flex h-16 items-center justify-between gap-4 lg:h-20">
          <Link href="/" aria-label="Home" className="shrink-0">
            <Wordmark />
          </Link>

          <nav aria-label="Primary" className="hidden items-center gap-1 lg:flex">
            {NAV_LINKS.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className="rounded-[--radius-sm] px-4 py-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                {l.label}
              </Link>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <div className="hidden items-center gap-4 lg:flex">
              <Link
                href={isAuthed ? "/admin" : "/login"}
                className="text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                {isAuthed ? "Dashboard" : "Login"}
              </Link>

              <button
                type="button"
                onClick={() => setListOpen(true)}
                className="relative grid size-10 place-items-center rounded-[--radius-sm] border border-border text-foreground transition-colors hover:bg-muted"
                aria-label={`Your list, ${itemCount} ${itemCount === 1 ? "item" : "items"}`}
              >
                <ClipboardList className="size-4" aria-hidden />
                {itemCount > 0 && (
                  <span className="absolute -right-1.5 -top-1.5 grid min-w-4 place-items-center rounded-full bg-foreground px-1 text-[0.625rem] font-semibold text-background tabular-nums">
                    {itemCount}
                  </span>
                )}
              </button>

              <Link href="/list" className={buttonVariants({ variant: "primary", size: "sm" })}>
                Request Quote →
              </Link>
            </div>

            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-expanded={menuOpen}
              aria-controls="mobile-menu"
              className="flex items-center gap-1.5 rounded-[--radius-sm] border border-border px-3 py-2 text-xs font-semibold uppercase tracking-[0.14em] transition-colors hover:bg-muted lg:hidden"
            >
              Menu
              <Menu className="size-4" aria-hidden />
            </button>
          </div>
        </div>
      </header>

      <AnimatePresence>
        {menuOpen && (
          <>
            <motion.div
              className="fixed inset-0 z-50 bg-foreground/20 lg:hidden"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
              onClick={() => setMenuOpen(false)}
              aria-hidden
            />

            <motion.div
              id="mobile-menu"
              role="dialog"
              aria-modal="true"
              aria-label="Menu"
              className="fixed inset-x-0 top-0 z-50 flex max-h-dvh flex-col overflow-y-auto bg-background lg:hidden"
              initial={{ y: "-100%" }}
              animate={{ y: 0 }}
              exit={{ y: "-100%" }}
              transition={{ duration: 0.45, ease: EASE_OUT_EXPO }}
            >
              <div className="container-page flex h-16 items-center justify-between">
                <Wordmark />
                <button
                  type="button"
                  onClick={() => setMenuOpen(false)}
                  aria-label="Close menu"
                  className="grid size-10 place-items-center rounded-[--radius-sm] border border-border transition-colors hover:bg-muted"
                >
                  <X className="size-4" />
                </button>
              </div>

              <nav aria-label="Mobile" className="container-page flex-1 pb-10 pt-4">
                <ul className="divide-y divide-border border-y border-border">
                  {NAV_LINKS.map((l) => (
                    <li key={l.href}>
                      <Link
                        href={l.href}
                        onClick={() => setMenuOpen(false)}
                        className="block py-5 font-display text-2xl font-medium tracking-tight transition-colors hover:text-accent"
                      >
                        {l.label}
                      </Link>
                    </li>
                  ))}
                </ul>

                <div className="mt-8 grid gap-3">
                  <Link
                    href="/list"
                    onClick={() => setMenuOpen(false)}
                    className={cn(buttonVariants({ variant: "primary", size: "lg" }), "w-full")}
                  >
                    Request Quote →
                  </Link>
                  <button
                    type="button"
                    onClick={openList}
                    className={cn(buttonVariants({ variant: "outline", size: "lg" }), "w-full")}
                  >
                    <ClipboardList aria-hidden />
                    Your list{itemCount > 0 ? ` (${itemCount})` : ""}
                  </button>
                  <Link
                    href={isAuthed ? "/admin" : "/login"}
                    onClick={() => setMenuOpen(false)}
                    className={cn(buttonVariants({ variant: "ghost", size: "lg" }), "w-full")}
                  >
                    {isAuthed ? "Dashboard" : "Login"}
                  </Link>
                </div>
              </nav>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}

/** Back-compat alias — existing layouts import `StoreHeader`. */
export const StoreHeader = SiteHeader;
