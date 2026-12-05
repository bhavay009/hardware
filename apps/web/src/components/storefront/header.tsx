"use client";

import { type FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, ClipboardList, MapPin, Menu, Search, UserRound, X } from "lucide-react";
import { SHOP } from "@/config/shop";
import { enquiryItemCount, useEnquiryStore } from "@/stores/enquiry-store";
import { useAuthStore } from "@/stores/auth-store";
import { Wordmark } from "@/components/landing/wordmark";

const NAV = [
  { href: "/categories", label: "Categories" },
  { href: "/products", label: "All products" },
  { href: "/bulk-orders", label: "Bulk orders" },
  { href: "/delivery", label: "Delivery" },
] as const;

/** Housie-inspired quick-commerce header, retaining this shop's identity. */
export function SiteHeader() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const lines = useEnquiryStore((state) => state.lines);
  const ready = useEnquiryStore((state) => state.ready);
  const isAuthed = useAuthStore((state) => state.accessToken !== null);
  const count = ready ? enquiryItemCount(lines) : 0;

  function search(event: FormEvent) {
    event.preventDefault();
    const value = query.trim();
    if (value) router.push(`/products?search=${encodeURIComponent(value)}`);
  }

  return (
    <header className="sticky top-0 z-40 border-b border-[#e4e8e0] bg-white/95 shadow-[0_2px_18px_rgba(20,30,20,0.06)] backdrop-blur-xl">
      <div className="hidden bg-[#142019] px-4 py-2 text-center text-[11px] font-bold uppercase tracking-[0.08em] text-white sm:block sm:text-xs">
        <span className="text-[#d9ef9d]">Built for Gurugram.</span> Quality materials · fair prices · dependable delivery
      </div>

      <div className="container-page">
        <div className="flex h-[64px] items-center gap-3 lg:h-[78px] lg:gap-6">
          <Link href="/" aria-label="Home" className="shrink-0">
            <Wordmark />
          </Link>

          <Link
            href="/delivery"
            className="hidden min-w-[180px] items-center gap-2 border-l border-[#e7e9e4] pl-5 lg:flex"
          >
            <MapPin className="size-5 shrink-0 text-[#4f8f42]" aria-hidden />
            <span className="min-w-0">
              <span className="block text-[11px] font-medium text-[#737a70]">Delivering in</span>
              <span className="flex items-center gap-1 text-sm font-extrabold text-[#172018]">
                Gurugram <ChevronDown className="size-3.5" />
              </span>
            </span>
          </Link>

          <form onSubmit={search} role="search" className="hidden min-w-0 flex-1 md:block">
            <label className="flex h-12 items-center gap-3 rounded-xl border border-[#dfe4dd] bg-[#f5f7f3] px-4 focus-within:border-[#4f8f42] focus-within:bg-white">
              <Search className="size-5 shrink-0 text-[#5d665d]" aria-hidden />
              <span className="sr-only">Search products</span>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder='Search for "tap", "pipe", "drill machine"...'
                className="min-w-0 flex-1 bg-transparent text-sm font-medium text-[#172018] outline-none placeholder:text-[#818881]"
              />
            </label>
          </form>

          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            {isAuthed && (
              <Link
                href="/admin"
                className="hidden h-11 items-center gap-2 rounded-xl px-3 text-sm font-bold text-[#263128] hover:bg-[#f1f4ef] sm:flex"
              >
                <UserRound className="size-5" />
                Account
              </Link>
            )}
            <Link
              href="/list"
              className="relative hidden h-11 items-center gap-2 rounded-xl bg-[#17251b] px-3.5 text-sm font-extrabold text-white shadow-[0_6px_18px_rgba(23,37,27,0.16)] transition hover:-translate-y-0.5 hover:bg-[#4f9344] sm:flex"
            >
              <ClipboardList className="size-5" />
              <span className="hidden sm:inline">My list</span>
              {count > 0 && (
                <span className="grid min-w-5 place-items-center rounded-full bg-white px-1 text-[10px] font-black text-[#387431]">
                  {count}
                </span>
              )}
            </Link>
            <button
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              className="grid size-11 place-items-center rounded-xl text-[#263128] hover:bg-[#f1f4ef] lg:hidden"
            >
              {menuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>
          </div>
        </div>

        <form onSubmit={search} role="search" className="pb-3 md:hidden">
          <label className="flex h-11 items-center gap-2.5 rounded-xl border border-[#dfe4dd] bg-[#f5f7f3] px-3.5 focus-within:border-[#4f8f42]">
            <Search className="size-4.5 text-[#5d665d]" />
            <span className="sr-only">Search products</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search products, brands and sizes"
              className="min-w-0 flex-1 bg-transparent text-sm font-medium text-[#172018] outline-none placeholder:text-[#818881]"
            />
          </label>
        </form>

        <nav className="hidden h-10 items-center gap-7 border-t border-[#edf0eb] text-xs font-bold text-[#4d574e] lg:flex">
          {NAV.map((item) => (
            <Link key={item.href} href={item.href} className="hover:text-[#4f8f42]">
              {item.label}
            </Link>
          ))}
        </nav>

        {menuOpen && (
          <nav className="grid gap-1 border-t border-[#edf0eb] py-3 lg:hidden">
            <Link href="/delivery" onClick={() => setMenuOpen(false)} className="flex items-center gap-2 rounded-lg px-3 py-3 text-sm font-bold hover:bg-[#f3f6f1]">
              <MapPin className="size-4 text-[#4f8f42]" /> Delivering in Gurugram
            </Link>
            {NAV.map((item) => (
              <Link key={item.href} href={item.href} onClick={() => setMenuOpen(false)} className="rounded-lg px-3 py-3 text-sm font-bold hover:bg-[#f3f6f1]">
                {item.label}
              </Link>
            ))}
          </nav>
        )}
      </div>
    </header>
  );
}

export const StoreHeader = SiteHeader;
