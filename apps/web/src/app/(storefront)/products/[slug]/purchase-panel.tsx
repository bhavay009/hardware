"use client";

import { useState } from "react";
import Image from "next/image";
import { ImageOff } from "lucide-react";
import { formatInr, QuantityStepper } from "@/components/storefront/catalog";
import { AddToListButton } from "@/components/storefront/add-to-list";
import { QuoteButtons } from "@/components/storefront/quote-buttons";
import { cn } from "@/lib/utils";
import type { ProductVariantDetail } from "@/lib/types";

/* ── Gallery ────────────────────────────────────────────────────────────────
   A client island only because switching the main image on a thumbnail click
   needs state. The images themselves are still the server-rendered payload —
   nothing here refetches. */

export function ProductGallery({
  images,
  productName,
}: {
  images: Array<{ id: string; url: string; altText: string | null; blurDataUrl: string | null }>;
  productName: string;
}) {
  const [activeId, setActiveId] = useState(images[0]?.id);
  const active = images.find((img) => img.id === activeId) ?? images[0];

  if (!active) {
    return (
      <div className="grid aspect-square w-full place-items-center rounded-[--radius-md] border border-border bg-tint">
        <ImageOff className="size-10 text-muted-foreground/40" aria-hidden />
      </div>
    );
  }

  return (
    <div>
      <div className="relative aspect-square w-full overflow-hidden rounded-[--radius-md] bg-tint">
        <Image
          key={active.id}
          src={active.url}
          alt={active.altText ?? productName}
          fill
          sizes="(min-width: 1024px) 50vw, 100vw"
          priority
          className="object-contain"
          placeholder={active.blurDataUrl ? "blur" : "empty"}
          blurDataURL={active.blurDataUrl ?? undefined}
        />
      </div>

      {images.length > 1 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {images.map((img) => (
            <button
              key={img.id}
              type="button"
              onClick={() => setActiveId(img.id)}
              aria-label={`Show image ${img.altText ?? productName}`}
              aria-pressed={img.id === active.id}
              className={cn(
                "relative size-16 shrink-0 overflow-hidden rounded-[--radius-sm] border bg-tint transition-colors",
                img.id === active.id ? "border-foreground" : "border-border hover:border-border-strong",
              )}
            >
              <Image src={img.url} alt="" fill sizes="64px" className="object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The interactive island on an otherwise server-rendered product page.
 *
 * Kept as small as possible: everything static (name, specs, description,
 * images) stays on the server for SEO and payload, and only the parts that need
 * live stock and per-customer pricing hydrate.
 */
export function ProductPurchasePanel({
  productName,
  productSlug,
  variants,
  gstRate,
}: {
  productName: string;
  productSlug: string;
  variants: ProductVariantDetail[];
  gstRate: number | null;
}) {
  const initial = variants.find((v) => v.isDefault) ?? variants[0];
  const [variantId, setVariantId] = useState(initial?.id ?? "");
  const selected = variants.find((v) => v.id === variantId) ?? initial;

  const min = selected ? Number(selected.minOrderQuantity) : 1;
  const step = selected ? Number(selected.stepQuantity) : 1;
  const [quantity, setQuantity] = useState(min);

  if (!selected) {
    return (
      <p className="mt-6 text-sm text-muted-foreground">
        This product has no purchasable variants right now.
      </p>
    );
  }

  const available = Number(selected.availableQuantity);

  function chooseVariant(v: ProductVariantDetail) {
    setVariantId(v.id);
    // Reset quantity to the new variant's minimum — carrying "10 bags" over to a
    // variant sold in tonnes would silently produce a nonsense order.
    setQuantity(Number(v.minOrderQuantity));
  }

  return (
    <div className="mt-6 border-t border-border pt-6">
      {/* Shows the shop's set rate when there is one — this is a quotation-first
          business, not a price-hidden one; "Price on request" is the honest
          fallback only when a variant genuinely has no rate set yet. */}
      <p className="font-display text-2xl font-bold text-accent-text">
        {selected.sellingPrice > 0 ? formatInr(selected.sellingPrice) : "Price on request"}
      </p>
      <p className="mt-1 font-mono text-2xs text-muted-foreground">
        quoted per {selected.unit.toLowerCase()}
        {gstRate !== null && ` · ${gstRate}% GST applies`}
      </p>

      <p className="mt-3 text-sm">
        {selected.inStock ? (
          available <= 30 ? (
            <span className="font-medium text-[--color-warning]">
              Only {selected.availableQuantity} {selected.unit.toLowerCase()} left
            </span>
          ) : (
            <span className="font-medium text-[--color-success]">In stock</span>
          )
        ) : (
          <span className="font-medium text-[--color-danger]">Out of stock</span>
        )}
      </p>

      {variants.length > 1 && (
        <fieldset className="mt-5">
          <legend className="mb-2 font-mono text-2xs uppercase tracking-[0.16em] text-muted-foreground">
            Variant
          </legend>
          <div className="flex flex-wrap gap-2">
            {variants.map((v) => {
              const isSelected = v.id === selected.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => chooseVariant(v)}
                  aria-pressed={isSelected}
                  disabled={!v.inStock}
                  className={
                    isSelected
                      ? "rounded-[--radius-sm] border border-foreground bg-foreground px-3 py-2 text-sm font-medium text-background"
                      : "rounded-[--radius-sm] border border-border px-3 py-2 text-sm transition-colors hover:border-border-strong disabled:opacity-40 disabled:line-through"
                  }
                >
                  {v.name}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      <div className="mt-5">
        <p className="mb-2 font-mono text-2xs uppercase tracking-[0.16em] text-muted-foreground">
          Quantity
        </p>
        <QuantityStepper
          value={quantity}
          onChange={setQuantity}
          min={min}
          max={selected.maxOrderQuantity ? Number(selected.maxOrderQuantity) : undefined}
          step={step}
          unit={selected.unit}
          disabled={!selected.inStock}
        />
      </div>

      {step > 1 && (
        <p className="mt-2 text-2xs text-muted-foreground">
          Sold in multiples of {step} {selected.unit.toLowerCase()}.
        </p>
      )}

      <AddToListButton
        line={{
          variantId: selected.id,
          productName,
          productSlug,
          variantName: selected.name,
          sku: selected.sku,
          unit: selected.unit,
          unitLabel: selected.unit,
        }}
        quantity={quantity}
        label="ADD TO QUOTE →"
        hideIcon
        size="lg"
        className="mt-6"
      />

      {/* Quoting is separate from ordering on purpose. Trade customers rarely
          buy off a web page — they ask for a rate first, and they ask on
          WhatsApp. This carries the exact variant, quantity and
          SKU into that message so the reply can be a number. Available even
          when the item is out of stock, because "when can you get it" is a
          perfectly good enquiry. */}
      <div className="mt-4 border-t border-border pt-4">
        <QuoteButtons
          size="sm"
          stack
          request={{
            lines: [
              {
                productName,
                variantName: selected.name,
                sku: selected.sku,
                quantity,
                unit: selected.unit,
              },
            ],
            source: "product page",
          }}
        />
      </div>

      <p className="mt-3 font-mono text-2xs text-muted-foreground">
        SKU {selected.sku}
      </p>
    </div>
  );
}
