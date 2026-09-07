import { Instagram, MapPin, MessageCircle } from "lucide-react";
import { Wordmark } from "@/components/landing/wordmark";
import {
  SHOP,
  mapsEnabled,
  addressEnabled,
  instagramEnabled,
} from "@/config/shop";
import { cn } from "@/lib/utils";

/**
 * Site footer.
 *
 * Quiet by design — the header and the mobile action bar already carry the
 * urgent calls to action (call, WhatsApp, request a quote), so the footer's
 * job is simply to be a complete, calm map of the site: every real route in
 * one place, plus the shop's actual contact details, nothing invented.
 */

const SHOP_LINKS = [
  { label: "Products", href: "/products" },
  { label: "Categories", href: "/categories" },
  { label: "Request Quote", href: "/list" },
  { label: "Bulk Orders", href: "/bulk-orders" },
] as const;

const COMPANY_LINKS = [
  { label: "Delivery", href: "/delivery" },
  { label: "About", href: "/about" },
  { label: "Contact", href: "/contact" },
] as const;

const GENERAL_ENQUIRY = "I would like to enquire about material availability and rates.";

function locationLine(): string | null {
  if (addressEnabled) {
    const a = SHOP.address;
    return [a.city, a.state].filter(Boolean).join(", ") || a.line1;
  }
  return null;
}

export function SiteFooter() {
  const location = locationLine();

  return (
    <footer className="border-t border-border bg-background">
      <div className="container-page py-16 sm:py-20">
        <div className="grid gap-12 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <div>
            <Wordmark />
            <p className="mt-5 max-w-xs text-sm leading-relaxed text-muted-foreground">
              {SHOP.tagline}
            </p>

            <div className="mt-6 flex items-center gap-3">
              <a
                href={`https://wa.me/${SHOP.whatsapp}?text=${encodeURIComponent(GENERAL_ENQUIRY)}`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Message us on WhatsApp"
                className="grid size-9 place-items-center rounded-[--radius-sm] border border-border text-foreground transition-colors hover:border-accent hover:text-accent"
              >
                <MessageCircle className="size-4" aria-hidden />
              </a>

              {instagramEnabled && (
                <a
                  href={SHOP.instagramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Follow us on Instagram"
                  className="grid size-9 place-items-center rounded-[--radius-sm] border border-border text-foreground transition-colors hover:border-accent hover:text-accent"
                >
                  <Instagram className="size-4" aria-hidden />
                </a>
              )}

              {mapsEnabled && (
                <a
                  href={SHOP.mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Get directions"
                  className="grid size-9 place-items-center rounded-[--radius-sm] border border-border text-foreground transition-colors hover:border-accent hover:text-accent"
                >
                  <MapPin className="size-4" aria-hidden />
                </a>
              )}
            </div>
          </div>

          <div>
            <p className="font-mono text-2xs uppercase tracking-[0.16em] text-muted-foreground">
              Shop
            </p>
            <ul className="mt-4 space-y-3">
              {SHOP_LINKS.map((l) => (
                <li key={l.href}>
                  <a
                    href={l.href}
                    className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <p className="font-mono text-2xs uppercase tracking-[0.16em] text-muted-foreground">
              Company
            </p>
            <ul className="mt-4 space-y-3">
              {COMPANY_LINKS.map((l) => (
                <li key={l.href}>
                  <a
                    href={l.href}
                    className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>

            {location && (
              <p className="mt-6 flex items-start gap-2 text-sm text-muted-foreground">
                <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                {location}
              </p>
            )}
          </div>
        </div>

        <div
          className={cn(
            "mt-14 flex flex-col items-center justify-between gap-4 border-t border-border pt-8",
            "sm:flex-row",
          )}
        >
          <p className="text-xs text-muted-foreground">
            © {new Date().getFullYear()} {SHOP.name}. All rights reserved.
          </p>

          {/* Deliberately small and last: this is the shop's own way in to
              the admin, not something a customer ever needs. */}
          <a
            href="/login"
            className="font-mono text-2xs uppercase tracking-[0.16em] text-muted-foreground/60 transition-colors hover:text-accent"
          >
            Staff
          </a>
        </div>
      </div>
    </footer>
  );
}

/** Back-compat alias — existing layouts import `Footer`. */
export const Footer = SiteFooter;
