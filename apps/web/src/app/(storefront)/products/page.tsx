"use client";

import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, Loader2, Plus, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui";
import { EmptyState, Filters, ProductGrid } from "@/components/storefront/catalog";
import { useProducts } from "@/hooks";
import { useUiStore } from "@/stores/ui-store";
import { userMessage } from "@/lib/api-error";

export default function ProductsPage() {
  return (
    // useSearchParams needs a Suspense boundary or the whole route is forced
    // into client-side rendering at build time.
    <Suspense fallback={<PageSkeleton />}>
      <ProductsView />
    </Suspense>
  );
}

function ProductsView() {
  const router = useRouter();
  const params = useSearchParams();
  const mobileFiltersOpen = useUiStore((s) => s.mobileFiltersOpen);
  const setMobileFiltersOpen = useUiStore((s) => s.setMobileFiltersOpen);

  const search = params.get("search") ?? undefined;
  const query = {
    search,
    categoryId: params.get("categoryId") ?? undefined,
    brandId: params.get("brandId") ?? undefined,
    minPrice: params.get("minPrice") ?? undefined,
    maxPrice: params.get("maxPrice") ?? undefined,
    inStock: params.get("inStock") ?? undefined,
    sort: params.get("sort") ?? "relevance",
    cursor: params.get("cursor") ?? undefined,
    limit: 24,
  };

  const { data, isLoading, isFetching, error } = useProducts(query);

  function setSort(value: string) {
    const next = new URLSearchParams(params.toString());
    next.set("sort", value);
    next.delete("cursor");
    router.push(`/products?${next.toString()}`, { scroll: false });
  }

  function loadMore() {
    if (!data?.nextCursor) return;
    const next = new URLSearchParams(params.toString());
    next.set("cursor", data.nextCursor);
    router.push(`/products?${next.toString()}`, { scroll: false });
  }

  return (
    <div className="container-page py-10">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-display-sm font-semibold">
            {search ? `Results for “${search}”` : "All products"}
          </h1>
          {data && (
            <p className="mt-2 text-sm text-muted-foreground">
              {data.data.length}
              {data.hasMore ? "+" : ""} {data.data.length === 1 ? "product" : "products"}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="lg:hidden"
            onClick={() => setMobileFiltersOpen(true)}
          >
            <SlidersHorizontal />
            Filters
          </Button>

          <label htmlFor="sort" className="sr-only">Sort products</label>
          <div className="relative">
            <select
              id="sort"
              value={params.get("sort") ?? "relevance"}
              onChange={(e) => setSort(e.target.value)}
              className="h-9 appearance-none rounded-[--radius-sm] border border-border bg-surface pl-3 pr-8 text-sm transition-colors hover:border-border-strong focus:border-accent focus:outline-none"
            >
              <option value="relevance">Most relevant</option>
              <option value="newest">Newest first</option>
              <option value="rating">Best rated</option>
            </select>
            <ChevronDown
              aria-hidden
              className="pointer-events-none absolute right-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
          </div>
        </div>
      </div>

      <div className="grid gap-8 lg:grid-cols-[240px_minmax(0,1fr)]">
        <Filters className="hidden lg:block" />

        {/* Mobile filter sheet — slides up from the bottom rather than in from
            the side, so it reads as a sheet, not a nav drawer. */}
        <AnimatePresence>
          {mobileFiltersOpen && (
            <div className="fixed inset-0 z-50 lg:hidden">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="absolute inset-0 bg-black/40 backdrop-blur-sm"
                onClick={() => setMobileFiltersOpen(false)}
                aria-hidden
              />
              <motion.div
                initial={{ y: "100%" }}
                animate={{ y: 0 }}
                exit={{ y: "100%" }}
                transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                role="dialog"
                aria-modal="true"
                aria-label="Filters"
                className="absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto rounded-t-[--radius-lg] border-t border-border bg-background p-5 pb-8"
              >
                <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-border" aria-hidden />
                <div className="mb-4 flex items-center justify-between border-b border-border pb-4">
                  <span className="font-display text-sm font-semibold">Filters</span>
                  <button
                    type="button"
                    onClick={() => setMobileFiltersOpen(false)}
                    aria-label="Close filters"
                    className="grid size-9 place-items-center rounded-[--radius-sm] hover:bg-muted"
                  >
                    <X className="size-4" />
                  </button>
                </div>
                <Filters />
                <Button className="mt-6 w-full" onClick={() => setMobileFiltersOpen(false)}>
                  Show results
                </Button>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        <div>
          {error ? (
            <EmptyState
              title="Could not load products"
              body={userMessage(error)}
              action={<Button onClick={() => router.refresh()}>Try again</Button>}
            />
          ) : isLoading ? (
            <GridSkeleton />
          ) : !data || data.data.length === 0 ? (
            <EmptyState
              title="Can't find what you're looking for?"
              body="Add the item to your order anyway. Tell us the name, size, brand or any detail you know and our team will source the closest match."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button onClick={() => router.push(`/list?custom=${encodeURIComponent(search ?? "")}`)}><Plus /> Add custom item</Button>
                  <Button variant="outline" onClick={() => router.push("/products")}>Clear filters</Button>
                </div>
              }
            />
          ) : (
            <>
              {/* Dim rather than unmount while refetching, so changing a filter
                  does not collapse the page to a spinner. */}
              <div className={isFetching ? "opacity-60 transition-opacity" : "transition-opacity"}>
                <ProductGrid products={data.data} />
              </div>

              {data.hasMore && (
                <div className="mt-10 flex justify-center">
                  <Button variant="outline" onClick={loadMore} disabled={isFetching}>
                    {isFetching && <Loader2 className="animate-spin" />}
                    Load more
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function GridSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="overflow-hidden rounded-[--radius-lg] border border-border">
          <div className="aspect-[4/3] animate-pulse bg-muted" />
          <div className="space-y-2 p-4">
            <div className="h-3 w-16 animate-pulse rounded bg-muted" />
            <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
            <div className="h-6 w-24 animate-pulse rounded bg-muted" />
          </div>
        </div>
      ))}
    </div>
  );
}

function PageSkeleton() {
  return (
    <div className="container-page py-10">
      <div className="h-10 w-48 animate-pulse rounded bg-muted" />
      <div className="mt-8">
        <GridSkeleton />
      </div>
    </div>
  );
}
