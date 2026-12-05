"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Minus, Package, Plus, SlidersHorizontal, X } from "lucide-react";
import { useState, useTransition } from "react";
import { Badge } from "@/components/ui";
import { StaggerItem, Stagger } from "@/components/motion";
import { useEnquiryStore } from "@/stores/enquiry-store";
import { useUiStore } from "@/stores/ui-store";
import { useBrands, useCategories } from "@/hooks";
import { cn, formatPaise } from "@/lib/utils";
import type { ProductCard as ProductCardType } from "@/lib/types";

/* ── Quantity stepper ────────────────────────────────────────────────────────
   `step` is not decoration: steel ships in bundles of ten and wire in 90 m
   coils, so the API rejects a quantity that is not a multiple. Enforcing it in
   the control means the user never composes an order the warehouse can't pick. */

export function QuantityStepper({
  value,
  onChange,
  min = 1,
  max,
  step = 1,
  unit,
  disabled,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  disabled?: boolean;
}) {
  const dec = () => onChange(Math.max(min, round(value - step)));
  const inc = () => onChange(max ? Math.min(max, round(value + step)) : round(value + step));
  // Floating-point steps (0.5 kg, 0.1 m) accumulate error; round to the 3
  // decimals the database stores.
  const round = (n: number) => Math.round(n * 1000) / 1000;

  return (
    <div className="inline-flex items-center rounded-[--radius-sm] border border-border">
      <button
        type="button"
        onClick={dec}
        disabled={disabled || value <= min}
        aria-label="Decrease quantity"
        className="grid size-9 place-items-center rounded-l-[--radius-sm] transition-colors hover:bg-muted disabled:opacity-40"
      >
        <Minus className="size-3.5" />
      </button>
      <span className="min-w-14 px-2 text-center text-sm font-medium tabular-nums">
        {value}
        {unit && <span className="ml-1 text-2xs text-muted-foreground">{unit.toLowerCase()}</span>}
      </span>
      <button
        type="button"
        onClick={inc}
        disabled={disabled || (max !== undefined && value >= max)}
        aria-label="Increase quantity"
        className="grid size-9 place-items-center rounded-r-[--radius-sm] transition-colors hover:bg-muted disabled:opacity-40"
      >
        <Plus className="size-3.5" />
      </button>
    </div>
  );
}

/* ── Product card ───────────────────────────────────────────────────────── */

export function ProductCard({
  product,
  featured = false,
}: {
  product: ProductCardType;
  /** A quiet marker for the first card in a row — a thin accent rule, never
      a fill. */
  featured?: boolean;
}) {
  const add = useEnquiryStore((s) => s.add);
  const lines = useEnquiryStore((s) => s.lines);
  const setQuantity = useEnquiryStore((s) => s.setQuantity);
  const openList = useUiStore((s) => s.setCartOpen);
  const currentLine = product.defaultVariantId
    ? lines.find((line) => line.variantId === product.defaultVariantId)
    : undefined;

  function addToQuote(e: React.MouseEvent) {
    // The tile itself is a link, so the quick-add must not navigate too.
    e.preventDefault();
    e.stopPropagation();
    if (!product.defaultVariantId) return;
    add({
      variantId: product.defaultVariantId,
      productName: product.name,
      productSlug: product.slug,
      variantName: "",
      sku: "",
      unit: product.price?.unit ?? "",
      unitLabel: product.price?.unit ?? null,
    });
    openList(true);
  }

  return (
    <Link
      href={`/products/${product.slug}`}
      className={cn(
        "group relative flex h-full flex-col overflow-hidden rounded-2xl border bg-white",
        "transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]",
        "hover:-translate-y-0.5 hover:border-[#cad8c7] hover:shadow-[0_8px_24px_rgba(40,65,40,0.08)]",
        featured ? "border-[#b7d4b2]" : "border-[#e1e6df]",
      )}
    >
      {/* Image — only rendered once the product actually has a photo; no
          placeholder box for the (currently common) case of no image yet. */}
      {product.image && (
        <div className="relative aspect-square w-full shrink-0 overflow-hidden bg-[#f4f6f2]">
          <Image
            src={product.image.url}
            alt={product.image.altText ?? product.name}
            fill
            sizes="(min-width: 1280px) 22vw, (min-width: 640px) 33vw, 50vw"
            className="object-cover transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.03]"
            placeholder={product.image.blurDataUrl ? "blur" : "empty"}
            blurDataURL={product.image.blurDataUrl ?? undefined}
          />
          {!product.inStock && (
            <span className="absolute left-2 top-2 rounded-[--radius-xs] border border-border-strong bg-surface/95 px-2 py-0.5 font-mono text-2xs font-medium uppercase tracking-[0.1em] text-muted-foreground">
              Out of stock
            </span>
          )}
        </div>
      )}
      {!product.image && (
        <div className="relative grid aspect-square w-full shrink-0 place-items-center overflow-hidden bg-[#f3f6f1]">
          <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-[#e8eee5] to-transparent" />
          <span className="relative grid size-16 place-items-center rounded-2xl bg-white text-[#7f917d] shadow-sm">
            <Package className="size-8" aria-hidden />
          </span>
          <span className="absolute left-2.5 top-2.5 rounded-lg bg-white px-2 py-1 text-[10px] font-extrabold text-[#4c7048] shadow-sm">
            Local stock
          </span>
        </div>
      )}

      {/* Body */}
      <div className="flex flex-1 flex-col p-3.5 sm:p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#778077]">
            {product.category.name}
          </p>
          {!product.inStock && !product.image && (
            <span className="rounded-[--radius-xs] border border-border-strong px-2 py-0.5 font-mono text-2xs font-medium uppercase tracking-[0.1em] text-muted-foreground">
              Out of stock
            </span>
          )}
        </div>

        <h3 className="mt-1.5 line-clamp-2 min-h-10 text-sm font-extrabold leading-snug text-[#1f2920]">
          {product.name}
        </h3>

        {product.brand && (
          <p className="mt-1 text-xs text-muted-foreground">{product.brand.name}</p>
        )}

        {product.shortDescription && (
          <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
            {product.shortDescription}
          </p>
        )}

        {product.price && (
          <div className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-base font-black text-[#1d271e]">
              {formatPaise(product.price.sellingPrice)}
            </span>
            {product.price.mrp > product.price.sellingPrice && (
              <>
                <span className="text-xs text-muted-foreground line-through">
                  {formatPaise(product.price.mrp)}
                </span>
                <span className="rounded-md bg-[#e9f5e6] px-1.5 py-0.5 text-2xs font-extrabold text-[#397833]">
                  {Math.round((1 - product.price.sellingPrice / product.price.mrp) * 100)}% off
                </span>
              </>
            )}
            <span className="w-full text-2xs text-muted-foreground">
              per {product.price.unit.toLowerCase()}
            </span>
          </div>
        )}

        <div className="mt-auto" />

        {!product.price && (
          <p className="mt-3 text-xs font-bold text-[#657265]">Price on confirmation</p>
        )}

        {currentLine ? (
          <div className="mt-3 flex h-10 items-center justify-between rounded-xl bg-[#4f9344] px-1 text-white" onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}>
            <button type="button" aria-label={`Decrease ${product.name}`} className="grid size-8 place-items-center rounded-lg hover:bg-white/15" onClick={() => setQuantity(currentLine.variantId, currentLine.quantity - 1)}>
              <Minus className="size-4" />
            </button>
            <span className="text-sm font-black tabular-nums">{currentLine.quantity}</span>
            <button type="button" aria-label={`Increase ${product.name}`} className="grid size-8 place-items-center rounded-lg hover:bg-white/15" onClick={() => setQuantity(currentLine.variantId, currentLine.quantity + 1)}>
              <Plus className="size-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={addToQuote}
            disabled={!product.defaultVariantId}
            aria-label={`Add ${product.name} to your list`}
            className={cn(
              "mt-3 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-[#4f9344] bg-white",
              "text-xs font-extrabold text-[#43813a] transition-colors duration-200",
              "hover:bg-[#4f9344] hover:text-white",
              "disabled:pointer-events-none disabled:opacity-40",
            )}
          >
            + Add
          </button>
        )}
      </div>
    </Link>
  );
}

export function ProductGrid({ products }: { products: ProductCardType[] }) {
  return (
    <Stagger
      className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4"
      gap={0.05}
    >
      {products.map((p, i) => (
        <StaggerItem key={p.id}>
          <ProductCard product={p} featured={i === 0} />
        </StaggerItem>
      ))}
    </Stagger>
  );
}

/* ── Filters ─────────────────────────────────────────────────────────────────
   Filter state lives in the URL, not in component state. That makes every
   filtered view shareable, bookmarkable, and correct under the back button —
   and it means a page refresh doesn't silently reset what the user selected. */

export function Filters({ className }: { className?: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const [, startTransition] = useTransition();
  const { data: categories } = useCategories();
  const { data: brands } = useBrands();

  function setParam(key: string, value: string | null) {
    const next = new URLSearchParams(params.toString());
    if (value === null || value === "") next.delete(key);
    else next.set(key, value);
    next.delete("cursor"); // a changed filter invalidates the current page cursor
    startTransition(() => router.push(`/products?${next.toString()}`, { scroll: false }));
  }

  const activeCount = ["categoryId", "brandId", "inStock"].filter((k) =>
    params.get(k),
  ).length;

  return (
    <aside className={cn("space-y-6", className)} aria-label="Product filters">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 font-display text-sm font-semibold">
          <SlidersHorizontal className="size-4" />
          Filters
          {activeCount > 0 && (
            <Badge variant="accent" size="sm">{activeCount}</Badge>
          )}
        </h2>
        {activeCount > 0 && (
          <button
            type="button"
            onClick={() => startTransition(() => router.push("/products"))}
            className="text-xs text-accent hover:underline"
          >
            Clear all
          </button>
        )}
      </div>

      <FilterGroup title="Category">
        <div className="flex flex-wrap gap-1.5">
          {(categories?.data ?? []).slice(0, 12).map((c) => (
            <FilterChip
              key={c.id}
              label={c.name}
              count={c._count.products}
              checked={params.get("categoryId") === c.id}
              onSelect={() => setParam("categoryId", params.get("categoryId") === c.id ? null : c.id)}
            />
          ))}
        </div>
      </FilterGroup>

      <FilterGroup title="Brand">
        <div className="flex flex-wrap gap-1.5">
          {(brands?.data ?? []).slice(0, 12).map((b) => (
            <FilterChip
              key={b.id}
              label={b.name}
              checked={params.get("brandId") === b.id}
              onSelect={() => setParam("brandId", params.get("brandId") === b.id ? null : b.id)}
            />
          ))}
        </div>
      </FilterGroup>

      <FilterGroup title="Availability">
        <label className="flex cursor-pointer items-center gap-2.5 py-1.5 text-sm">
          <input
            type="checkbox"
            checked={params.get("inStock") === "true"}
            onChange={(e) => setParam("inStock", e.target.checked ? "true" : null)}
            className="size-4 accent-[--accent]"
          />
          In stock only
        </label>
      </FilterGroup>
    </aside>
  );
}

function FilterGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-border pt-5">
      <h3 className="mb-3 font-mono text-2xs uppercase tracking-[0.16em] text-muted-foreground">
        {title}
      </h3>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

/** A small pill — the "chip" filter pattern. Semantically a toggle button, not
    a real radio group, so clicking the active chip deselects it. */
function FilterChip({
  label,
  count,
  checked,
  onSelect,
}: {
  label: string;
  count?: number;
  checked: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={checked}
      onClick={onSelect}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors duration-150",
        checked
          ? "border-foreground bg-foreground text-background"
          : "border-border text-foreground hover:border-border-strong hover:bg-muted",
      )}
    >
      {label}
      {count !== undefined && (
        <span className={cn("tabular-nums", checked ? "text-background/70" : "text-muted-foreground")}>
          {count}
        </span>
      )}
    </button>
  );
}

/* ── Empty state ────────────────────────────────────────────────────────── */

export function EmptyState({
  title,
  body,
  action,
}: {
  title: string;
  body: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="grid place-items-center rounded-[--radius-lg] border border-dashed border-border py-20 text-center">
      <div className="max-w-sm px-6">
        <div className="mx-auto grid size-12 place-items-center rounded-full bg-muted">
          <X className="size-5 text-muted-foreground" aria-hidden />
        </div>
        <h3 className="mt-4 font-display text-lg font-semibold">{title}</h3>
        <p className="mt-2 text-sm text-muted-foreground">{body}</p>
        {action && <div className="mt-6">{action}</div>}
      </div>
    </div>
  );
}
