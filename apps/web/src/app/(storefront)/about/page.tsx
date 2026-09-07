import type { Metadata } from "next";
import { Eyebrow, LinkButton } from "@/components/ui";
import { SHOP } from "@/config/shop";

export const metadata: Metadata = {
  title: "About us",
  description: `${SHOP.description} ${SHOP.hours}.`,
};

/**
 * A grounded "about" page built only from what `SHOP` actually contains.
 *
 * Deliberately plain: no founding story, no invented customer counts, no
 * "established since" line — `business.establishedYear` is currently unset,
 * so that claim simply doesn't appear. What's true (name, tagline, hours, the
 * real brand list) is what's shown.
 */
export default function AboutPage() {
  const since = SHOP.business.establishedYear.length > 0;

  return (
    <div className="py-16 sm:py-24">
      <div className="container-page max-w-3xl">
        <Eyebrow>About us</Eyebrow>
        <h1 className="mt-5 font-display text-display-md font-bold">{SHOP.name}</h1>
        <p className="mt-3 text-lg text-muted-foreground">{SHOP.tagline}</p>
        {since && (
          <p className="mt-2 font-mono text-2xs uppercase tracking-[0.14em] text-accent-text">
            Serving since {SHOP.business.establishedYear}
          </p>
        )}

        <p className="mt-9 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
          {SHOP.description}
        </p>

        <p className="mt-6 max-w-2xl text-base leading-relaxed text-muted-foreground">
          We work the way a trade counter should: you tell us what you need, we quote a real
          rate against it, and it's delivered locally with GST billing. No account, no checkout —
          just a list and a call back.
        </p>

        <div className="mt-12 grid gap-8 border-t border-border pt-10 sm:grid-cols-2">
          <div>
            <p className="font-mono text-2xs uppercase tracking-[0.14em] text-muted-foreground">
              Hours
            </p>
            <p className="mt-2 text-sm font-medium">{SHOP.hours}</p>
          </div>

          {SHOP.business.deliveryAreas.length > 0 && (
            <div>
              <p className="font-mono text-2xs uppercase tracking-[0.14em] text-muted-foreground">
                Delivery areas
              </p>
              <p className="mt-2 text-sm font-medium">{SHOP.business.deliveryAreas.join(" · ")}</p>
            </div>
          )}
        </div>

        {SHOP.brands.length > 0 && (
          <div className="mt-12 border-t border-border pt-10">
            <p className="font-mono text-2xs uppercase tracking-[0.14em] text-muted-foreground">
              Brands on our shelves
            </p>
            <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2">
              {SHOP.brands.map((brand) => (
                <span key={brand} className="text-sm font-medium text-foreground">
                  {brand}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="mt-14 flex flex-wrap gap-3 border-t border-border pt-10">
          <LinkButton href="/products" size="lg">
            Browse products
          </LinkButton>
          <LinkButton href="/contact" variant="outline" size="lg">
            Get in touch
          </LinkButton>
        </div>
      </div>
    </div>
  );
}
