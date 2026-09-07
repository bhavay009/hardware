import type { Metadata } from "next";
import { Clock, Mail, MapPin, MessageCircle, Phone } from "lucide-react";
import { Eyebrow, LinkButton } from "@/components/ui";
import {
  SHOP,
  addressEnabled,
  emailEnabled,
  formatPhone,
  formattedAddress,
  mapsEnabled,
  telHref,
} from "@/config/shop";

export const metadata: Metadata = {
  title: "Contact us",
  description: `Contact ${SHOP.name}, a hardware shop in Gurugram — call, WhatsApp or visit for sanitaryware, pipes, paints and hardware.`,
};

const WHATSAPP_GREETING = `Hi ${SHOP.name}, I'd like to know more about your products and services.`;

/**
 * Standalone contact page — the address, phone, WhatsApp, email and hours
 * that already live on the homepage's contact block, promoted into their own
 * route. The structured lead-capture form lives at /list (Quote Builder) and
 * /bulk-orders; this page is the direct channels, not a third copy of that
 * form.
 */
export default function ContactPage() {
  const waHref = `https://wa.me/${SHOP.whatsapp}?text=${encodeURIComponent(WHATSAPP_GREETING)}`;

  return (
    <div className="py-16 sm:py-24">
      <div className="container-page max-w-3xl">
        <Eyebrow>Contact</Eyebrow>
        <h1 className="mt-5 font-display text-display-md font-bold">GET IN TOUCH</h1>
        <p className="mt-5 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
          Call, message us on WhatsApp, or visit the store. For a priced list of items, use the{" "}
          <a href="/list" className="underline underline-offset-4 hover:text-accent">
            quote builder
          </a>{" "}
          instead — we reply with rates, GST and availability.
        </p>

        <dl className="mt-12 space-y-6 border-t border-border pt-10">
          <div className="flex flex-wrap gap-4">
            <dt className="w-24 shrink-0 font-mono text-2xs uppercase tracking-wider text-muted-foreground">
              Call
            </dt>
            <dd className="flex flex-wrap gap-x-5 gap-y-1 text-sm font-medium">
              {SHOP.phones.map((p) => (
                <a key={p} href={telHref(p)} className="hover:text-accent">
                  {formatPhone(p)}
                </a>
              ))}
            </dd>
          </div>

          <div className="flex flex-wrap gap-4">
            <dt className="w-24 shrink-0 font-mono text-2xs uppercase tracking-wider text-muted-foreground">
              WhatsApp
            </dt>
            <dd className="text-sm font-medium">
              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-accent"
              >
                {formatPhone(SHOP.phones[0])}
              </a>
            </dd>
          </div>

          {emailEnabled && (
            <div className="flex flex-wrap gap-4">
              <dt className="w-24 shrink-0 font-mono text-2xs uppercase tracking-wider text-muted-foreground">
                Email
              </dt>
              <dd className="text-sm font-medium">
                <a href={`mailto:${SHOP.email}`} className="hover:text-accent">
                  {SHOP.email}
                </a>
              </dd>
            </div>
          )}

          {addressEnabled && (
            <div className="flex flex-wrap gap-4">
              <dt className="w-24 shrink-0 font-mono text-2xs uppercase tracking-wider text-muted-foreground">
                Shop
              </dt>
              <dd className="text-sm font-medium">{formattedAddress()}</dd>
            </div>
          )}

          <div className="flex flex-wrap gap-4">
            <dt className="w-24 shrink-0 font-mono text-2xs uppercase tracking-wider text-muted-foreground">
              Hours
            </dt>
            <dd className="text-sm font-medium">{SHOP.hours}</dd>
          </div>
        </dl>

        <div className="mt-10 flex flex-wrap gap-3 border-t border-border pt-10">
          <LinkButton
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            size="lg"
            className="bg-[#25D366] text-black hover:bg-[#1eb855]"
          >
            <MessageCircle aria-hidden />
            WhatsApp us
          </LinkButton>
          <LinkButton href={telHref(SHOP.phones[0])} variant="outline" size="lg">
            <Phone aria-hidden />
            Call now
          </LinkButton>
          {emailEnabled && (
            <LinkButton href={`mailto:${SHOP.email}`} variant="outline" size="lg">
              <Mail aria-hidden />
              Email us
            </LinkButton>
          )}
        </div>

        {mapsEnabled && (
          <a
            href={SHOP.mapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-10 flex items-center justify-between gap-4 rounded-[--radius-lg] border border-border bg-surface p-6 transition-colors hover:border-border-strong hover:bg-muted"
          >
            <div className="flex items-center gap-4">
              <span className="grid size-11 shrink-0 place-items-center rounded-[--radius-sm] bg-muted">
                <MapPin className="size-5 text-accent-text" aria-hidden />
              </span>
              <div>
                <p className="text-sm font-semibold">
                  {addressEnabled ? formattedAddress() : SHOP.name}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">Get directions</p>
              </div>
            </div>
            <span className="inline-flex items-center gap-2 text-xs font-medium text-accent-text">
              <Clock className="size-3.5" aria-hidden />
              {SHOP.hours}
            </span>
          </a>
        )}
      </div>
    </div>
  );
}
