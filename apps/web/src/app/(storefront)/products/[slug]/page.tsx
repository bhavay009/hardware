import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, PackageSearch, ShieldCheck, Star, Truck } from "lucide-react";
import { ProductGrid } from "@/components/storefront/catalog";
import { serverFetch } from "@/lib/api-client";
import { ApiError } from "@/lib/api-error";
import type { Page, ProductCard as ProductCardType, ProductDetail } from "@/lib/types";
import { SHOP, formatPhone, telHref } from "@/config/shop";
import { cn } from "@/lib/utils";
import { ProductGallery, ProductPurchasePanel } from "./purchase-panel";
import { FALLBACK_PRODUCTS, fallbackProductDetail } from "@/data/fallback-catalog";

/**
 * Server Component.
 *
 * The product page is the most SEO-critical route in the storefront, so the
 * name, description and specs are rendered on the server and cached with
 * a revalidation tag. Only the interactive part — variant choice, quantity,
 * add-to-cart — ships as a client island, because it depends on live stock and
 * the signed-in customer's price tier.
 */

/**
 * Three outcomes, not two.
 *
 * "This product does not exist" and "the catalogue is unreachable" need
 * different pages: the first is a 404, the second is a temporary outage where
 * the customer should still be handed a phone number. Collapsing them into
 * `null` would tell a customer a product was discontinued because a server
 * blipped — and throwing produces a bare 500, since a throw inside
 * `generateMetadata` runs before any error boundary exists.
 */
type ProductResult =
  | { status: "ok"; product: ProductDetail }
  | { status: "missing" }
  | { status: "unavailable" };

async function getProduct(slug: string): Promise<ProductResult> {
  try {
    const product = await serverFetch<ProductDetail>(`/catalog/products/${slug}`, {
      revalidate: 300,
      tags: [`product:${slug}`],
    });
    return { status: "ok", product };
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return { status: "missing" };
    const fallback = fallbackProductDetail(slug);
    return fallback ? { status: "ok", product: fallback } : { status: "missing" };
  }
}

/**
 * "More from this category" — a same-category query rather than a real
 * recommendation engine, which the API does not expose yet. Fetched on the
 * server, same as the product itself, so it is part of the crawlable page
 * rather than a client waterfall. Failure here is non-fatal: the rest of the
 * page is still useful without it, so an error just yields an empty rail.
 */
async function getRelatedProducts(categoryId: string, excludeSlug: string): Promise<ProductCardType[]> {
  try {
    const qs = new URLSearchParams({ categoryId, limit: "5" });
    const page = await serverFetch<Page<ProductCardType>>(`/catalog/products?${qs.toString()}`, {
      revalidate: 300,
      tags: [`category:${categoryId}`],
    });
    return page.data.filter((p) => p.slug !== excludeSlug).slice(0, 4);
  } catch {
    return FALLBACK_PRODUCTS.filter((p) => p.category.id === categoryId && p.slug !== excludeSlug).slice(0, 4);
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;

  /**
   * Metadata generation runs before the page renders, and a throw here bypasses
   * error.tsx entirely — producing a bare 500 instead of the friendly page. So
   * a catalogue outage degrades to a generic title and lets the page component
   * decide what the customer sees.
   */
  const result = await getProduct(slug);
  if (result.status !== "ok") {
    return { title: result.status === "missing" ? "Product not found" : "Product" };
  }

  const { product } = result;
  return {
    title: product.name,
    description:
      product.shortDescription ??
      `${product.name} — ${product.brand?.name ?? ""} ${product.category.name}`.trim(),
    openGraph: {
      title: product.name,
      description: product.shortDescription ?? undefined,
      type: "website",
    },
  };
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const result = await getProduct(slug);

  if (result.status === "missing") notFound();
  if (result.status === "unavailable") return <CatalogueUnavailable />;

  const { product } = result;
  const gstRate = product.taxRate ? Number(product.taxRate.ratePercent) : null;
  const related = await getRelatedProducts(product.category.id, product.slug);

  return (
    <div className="container-page py-8">
      <nav aria-label="Breadcrumb" className="mb-6">
        <ol className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
          <li><Link href="/" className="hover:text-accent">Home</Link></li>
          <li aria-hidden><ChevronRight className="size-3.5" /></li>
          <li><Link href="/products" className="hover:text-accent">Products</Link></li>
          <li aria-hidden><ChevronRight className="size-3.5" /></li>
          <li>
            <Link
              href={`/products?categoryId=${product.category.id}`}
              className="hover:text-accent"
            >
              {product.category.name}
            </Link>
          </li>
          <li aria-hidden><ChevronRight className="size-3.5" /></li>
          <li className="text-foreground">{product.name}</li>
        </ol>
      </nav>

      {/* LEFT: photography (only when the product actually has photos — no
          placeholder box reserving space for a picture that doesn't exist
          yet). RIGHT: identity, price, quantity, quote CTA. */}
      <div className={cn("grid gap-10", product.images.length > 0 && "lg:grid-cols-2")}>
        {product.images.length > 0 && (
          <div>
            <ProductGallery images={product.images} productName={product.name} />
          </div>
        )}

        <div className={cn("lg:self-start", product.images.length === 0 && "lg:max-w-2xl")}>
          {product.brand && (
            <Link
              href={`/products?brandId=${product.brand.id}`}
              className="font-mono text-2xs uppercase tracking-[0.16em] text-accent-text hover:underline"
            >
              {product.brand.name}
            </Link>
          )}

          <h1 className="mt-2 font-display text-[clamp(1.75rem,1.2rem+2vw,2.5rem)] font-bold leading-tight">
            {product.name}
          </h1>

          <Link
            href={`/products?categoryId=${product.category.id}`}
            className="mt-2 inline-block text-sm text-muted-foreground hover:text-accent"
          >
            {product.category.name}
          </Link>

          {product.ratingCount > 0 && (
            <div className="mt-3 flex items-center gap-2">
              <span className="flex" aria-hidden>
                {Array.from({ length: 5 }).map((_, i) => (
                  <Star
                    key={i}
                    className={
                      i < Math.round(product.ratingAverage)
                        ? "size-4 fill-gold text-gold"
                        : "size-4 text-border-strong"
                    }
                  />
                ))}
              </span>
              <span className="text-sm font-medium tabular-nums">
                {product.ratingAverage.toFixed(1)}
              </span>
              <span className="text-sm text-muted-foreground">
                ({product.ratingCount} reviews)
              </span>
            </div>
          )}

          {product.shortDescription && (
            <p className="mt-4 text-base leading-relaxed text-muted-foreground">
              {product.shortDescription}
            </p>
          )}

          {/* Client island: price/unit/availability, variant, quantity,
              add-to-quote, WhatsApp/email/phone. */}
          <ProductPurchasePanel
            productName={product.name}
            productSlug={product.slug}
            variants={product.variants}
            gstRate={gstRate}
          />

          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <Assurance icon={Truck} title="Local delivery" body="Delivered to your site" />
            <Assurance icon={ShieldCheck} title="GST invoice" body="HSN-coded, input-credit ready" />
          </div>

          {product.hsnCode && (
            <p className="mt-6 font-mono text-2xs text-muted-foreground">
              HSN {product.hsnCode}
              {gstRate !== null && ` · GST ${gstRate}%`}
            </p>
          )}
        </div>
      </div>

      {product.description && (
        <section className="mt-16 max-w-3xl" aria-labelledby="desc-heading">
          <h2 id="desc-heading" className="font-display text-xl font-semibold">
            Description
          </h2>
          <div className="mt-4 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
            {product.description}
          </div>
        </section>
      )}

      {product.specifications.length > 0 && (
        <section className="mt-16" aria-labelledby="specs-heading">
          <h2 id="specs-heading" className="font-display text-xl font-semibold">
            Specifications
          </h2>
          <dl className="mt-5 grid gap-x-10 gap-y-0 sm:grid-cols-2">
            {product.specifications.map((spec) => (
              <div
                key={spec.id}
                className="flex justify-between gap-4 border-b border-border py-3 text-sm"
              >
                <dt className="text-muted-foreground">{spec.name}</dt>
                <dd className="text-right font-medium">
                  {spec.value}
                  {spec.unit ? ` ${spec.unit}` : ""}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <section className="mt-16 max-w-3xl" aria-labelledby="delivery-heading">
        <h2 id="delivery-heading" className="font-display text-xl font-semibold">
          Delivery information
        </h2>
        <div className="mt-4 flex gap-3 rounded-[--radius-md] border border-border p-4">
          <Truck className="size-4 shrink-0 text-accent" aria-hidden />
          <p className="text-sm leading-relaxed text-muted-foreground">
            Delivered locally within our service area — check delivery availability for
            your pincode on the{" "}
            <Link href="/delivery" className="text-accent-text hover:underline">
              delivery page
            </Link>
            . {SHOP.hours}.
          </p>
        </div>
      </section>

      {related.length > 0 && (
        <section className="mt-16" aria-labelledby="related-heading">
          <div className="flex items-center gap-2">
            <PackageSearch className="size-4 text-accent" aria-hidden />
            <h2 id="related-heading" className="font-display text-xl font-semibold">
              More from {product.category.name}
            </h2>
          </div>
          <div className="mt-6">
            <ProductGrid products={related} />
          </div>
        </section>
      )}
    </div>
  );
}

function Assurance({
  icon: Icon,
  title,
  body,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  body: string;
}) {
  return (
    <div className="flex gap-3 rounded-[--radius-md] border border-border p-3">
      <Icon className="size-4 shrink-0 text-accent" />
      <div>
        <p className="text-sm font-medium">{title}</p>
        <p className="text-2xs text-muted-foreground">{body}</p>
      </div>
    </div>
  );
}

/**
 * Shown when the catalogue cannot be reached. Returns a normal 200 with
 * something useful on it — the shop's own contact details — rather than a 500,
 * because a customer who lands on an error page assumes the business is gone.
 */
function CatalogueUnavailable() {
  // Plain classes rather than `buttonVariants()`: that helper lives in a
  // "use client" module, and calling a client export from a Server Component
  // throws at render time — which is exactly the 500 this page exists to avoid.
  const base =
    "inline-flex h-13 w-full items-center justify-center gap-2 rounded-[--radius-md] px-7 text-base font-medium transition-all sm:w-auto";

  return (
    <div className="container-page py-20">
      <div className="mx-auto max-w-lg text-center">
        <p className="font-display text-sm font-bold uppercase tracking-[0.14em] text-accent-text">
          Temporarily unavailable
        </p>
        <h1 className="mt-3 font-display text-2xl font-bold sm:text-3xl">
          We could not load this item just now
        </h1>
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
          Please try again shortly. If you need it urgently, message or call us and
          we will confirm the rate and stock straight away.
        </p>
        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <a
            href={`https://wa.me/${SHOP.whatsapp}?text=${encodeURIComponent(
              "Hello, I would like to enquire about material availability and rates.",
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            className={`${base} bg-[#25D366] text-black hover:bg-[#1eb855]`}
          >
            WhatsApp us
          </a>
          <a
            href={telHref(SHOP.phones[0])}
            className={`${base} border border-border-strong hover:bg-muted`}
          >
            Call {formatPhone(SHOP.phones[0])}
          </a>
        </div>
      </div>
    </div>
  );
}
