import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, LayoutGrid } from "lucide-react";
import { serverFetch } from "@/lib/api-client";
import { categoryImage } from "@/lib/category-image";
import type { Category } from "@/lib/types";
import { FALLBACK_CATEGORIES } from "@/data/fallback-catalog";

/**
 * Server Component.
 *
 * Category browsing used to live behind a mega-menu in the header; it now has
 * its own crawlable page so a category link can be shared, bookmarked and
 * indexed on its own, the same reasoning that put filters on `/products` in
 * the URL rather than component state. Fetched on the server — like the
 * product detail page — because this is catalogue structure, not a live cart
 * or price, and can safely sit behind a revalidated cache.
 */

export const metadata: Metadata = {
  title: "Categories",
  description:
    "Browse the full Shree Luxmi Sanitary & Hardware catalogue by category — sanitaryware, CP fittings, pipes, tools and construction essentials.",
};

async function getCategories(): Promise<Category[]> {
  try {
    const res = await serverFetch<{ data: Category[] }>("/catalog/categories", {
      revalidate: 600,
      tags: ["categories"],
    });
    return res.data;
  } catch {
    // Non-fatal: the page still renders, just with an empty state and a way
    // to reach the full catalogue instead.
    return FALLBACK_CATEGORIES;
  }
}

export default async function CategoriesPage() {
  const categories = await getCategories();
  const topLevel = categories.filter((c) => c.depth === 0);
  const childrenOf = (id: string) => categories.filter((c) => c.parentId === id);

  return (
    <div className="container-page py-14 sm:py-20">
      <div className="max-w-2xl">
        <p className="font-mono text-2xs font-medium uppercase tracking-[0.16em] text-accent-text">
          Categories
        </p>
        <h1 className="mt-4 font-display text-[clamp(2rem,1.5rem+2.2vw,3rem)] font-bold uppercase leading-[1.05] tracking-tight">
          Shop by category
        </h1>
        <p className="mt-5 text-base leading-relaxed text-muted-foreground">
          Every category below is stocked and ready to quote — from sanitaryware and
          CP fittings to pipes, tools and construction essentials. Pick one to see
          what is in it, or browse the full catalogue at once.
        </p>
      </div>

      {topLevel.length === 0 ? (
        <NoCategories />
      ) : (
        <div className="mt-14 grid gap-3 sm:gap-4 lg:grid-cols-2">
          {topLevel.map((c, i) => {
            const kids = childrenOf(c.id);
            return (
              <div
                key={c.id}
                className="group overflow-hidden rounded-[--radius-md] border border-border bg-surface transition-colors duration-200 hover:border-border-strong"
              >
                <Link
                  href={`/products?categoryId=${c.id}`}
                  className="relative block aspect-[16/9] w-full overflow-hidden bg-tint"
                >
                  <Image
                    src={categoryImage(c, i)}
                    alt={c.name}
                    fill
                    sizes="(min-width: 1024px) 50vw, 100vw"
                    className="object-cover transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.03]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />

                  <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-5 sm:p-6">
                    <div className="min-w-0">
                      <p className="font-display text-xl font-bold uppercase leading-tight tracking-tight text-white sm:text-2xl">
                        {c.name}
                      </p>
                      <p className="mt-1.5 font-mono text-2xs uppercase tracking-[0.14em] text-white/75">
                        {c._count.products} {c._count.products === 1 ? "product" : "products"}
                      </p>
                    </div>
                    <span
                      aria-hidden
                      className="grid size-9 shrink-0 place-items-center rounded-full bg-white/15 text-white backdrop-blur-sm transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                    >
                      <ArrowUpRight className="size-4" />
                    </span>
                  </div>
                </Link>

                {kids.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 border-t border-border p-4">
                    {kids.map((k) => (
                      <Link
                        key={k.id}
                        href={`/products?categoryId=${k.id}`}
                        className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs text-foreground transition-colors duration-150 hover:border-foreground hover:bg-muted"
                      >
                        {k.name}
                        <span className="tabular-nums text-muted-foreground">
                          {k._count.products}
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-16 flex flex-col items-start justify-between gap-5 rounded-[--radius-md] border border-dashed border-border p-6 sm:flex-row sm:items-center sm:p-8">
        <div>
          <p className="font-display text-base font-semibold">Can&apos;t find what you need?</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Browse the full catalogue in one place, or send us your requirement directly.
          </p>
        </div>
        <Link
          href="/products"
          className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-[--radius-sm] border border-border-strong px-6 text-sm font-medium transition-colors duration-200 hover:border-foreground hover:bg-foreground hover:text-background"
        >
          Browse all products
          <ArrowUpRight className="size-4" />
        </Link>
      </div>
    </div>
  );
}

/**
 * Plain markup, not the shared `EmptyState` — that component lives in a
 * "use client" module, and this page has no other reason to cross the client
 * boundary. Shown only if the catalogue API is unreachable or genuinely has
 * no categories configured yet.
 */
function NoCategories() {
  return (
    <div className="mt-14 grid place-items-center rounded-[--radius-lg] border border-dashed border-border py-20 text-center">
      <div className="max-w-sm px-6">
        <div className="mx-auto grid size-12 place-items-center rounded-full bg-muted">
          <LayoutGrid className="size-5 text-muted-foreground" aria-hidden />
        </div>
        <h2 className="mt-4 font-display text-lg font-semibold">Categories unavailable</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          We could not load the category list just now. Browse the full catalogue instead,
          or check back shortly.
        </p>
        <Link
          href="/products"
          className="mt-6 inline-flex h-11 items-center justify-center gap-2 rounded-[--radius-sm] border border-border-strong px-6 text-sm font-medium transition-colors duration-200 hover:border-foreground hover:bg-foreground hover:text-background"
        >
          Browse all products
          <ArrowUpRight className="size-4" />
        </Link>
      </div>
    </div>
  );
}
