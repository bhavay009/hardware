"use client";

import { useState } from "react";
import { MessageCircle, Mail, Phone, Clock, MapPin } from "lucide-react";
import { Eyebrow, Input, Textarea, buttonVariants } from "@/components/ui";
import { Reveal, TextReveal } from "@/components/motion";
import { SHOP, emailEnabled, mapsEnabled, formatPhone, telHref } from "@/config/shop";
import { buildQuoteMessage, type QuoteRequest } from "@/lib/quote";
import { cn } from "@/lib/utils";

/**
 * Contact / enquiry section.
 *
 * The form it replaces called `preventDefault()` and went nowhere. This one has
 * no backend either — deliberately. It builds the WhatsApp (or email) message
 * from what the customer typed and hands it to their own app, so the enquiry
 * arrives in the shop's existing inbox from the customer's own number, with a
 * thread the shop can reply to. No server to keep up, no mail deliverability to
 * configure, and nothing to lose if the API is down.
 */
export function Contact() {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [site, setSite] = useState("");
  const [requirement, setRequirement] = useState("");

  /** The typed enquiry, shaped like any other quote request. */
  const request: QuoteRequest = {
    lines: [],
    note: [
      name && `Name: ${name}`,
      phone && `Phone: ${phone}`,
      site && `Site / area: ${site}`,
      requirement && `Requirement: ${requirement}`,
    ]
      .filter(Boolean)
      .join("\n"),
    source: "website enquiry form",
  };

  const ready = requirement.trim().length > 0;
  const message = buildQuoteMessage(request);
  const waHref = `https://wa.me/${SHOP.whatsapp}?text=${encodeURIComponent(message)}`;
  const mailHref = `mailto:${SHOP.email}?subject=${encodeURIComponent(
    "Material enquiry from website",
  )}&body=${encodeURIComponent(message)}`;

  return (
    <section id="contact" className="scroll-mt-24 py-24 sm:py-32">
      <div className="container-page">
        <div className="relative overflow-hidden rounded-[--radius-2xl] border border-border bg-surface">
          <div
            aria-hidden
            className="pointer-events-none absolute -right-24 -top-24 size-[420px] rounded-full opacity-25 blur-[110px]"
            style={{ background: "radial-gradient(circle, var(--accent) 0%, transparent 70%)" }}
          />

          <div className="grid gap-10 p-8 sm:p-12 lg:grid-cols-2 lg:gap-16">
            <div>
              <Reveal>
                <Eyebrow>Get a rate</Eyebrow>
              </Reveal>
              <TextReveal
                text="Tell us what you need."
                as="h2"
                className="mt-5 font-display text-display-sm font-semibold"
              />
              <Reveal delay={0.15}>
                <p className="mt-5 max-w-md text-base leading-relaxed text-muted-foreground">
                  Send the item list — typed, or a photo of the estimate or BOQ. We
                  reply with rates and what is in stock. Bulk and contractor rates on
                  request.
                </p>
              </Reveal>

              <Reveal delay={0.25}>
                <dl className="mt-9 space-y-4">
                  <div className="flex gap-4">
                    <dt className="w-20 shrink-0 font-mono text-2xs uppercase tracking-wider text-muted-foreground">
                      Call
                    </dt>
                    <dd className="flex flex-wrap gap-x-4 gap-y-1 text-sm font-medium">
                      {SHOP.phones.map((p) => (
                        <a key={p} href={telHref(p)} className="hover:text-accent">
                          {formatPhone(p)}
                        </a>
                      ))}
                    </dd>
                  </div>

                  {emailEnabled && (
                    <div className="flex gap-4">
                      <dt className="w-20 shrink-0 font-mono text-2xs uppercase tracking-wider text-muted-foreground">
                        Email
                      </dt>
                      <dd className="text-sm font-medium">
                        <a href={`mailto:${SHOP.email}`} className="hover:text-accent">
                          {SHOP.email}
                        </a>
                      </dd>
                    </div>
                  )}

                  {SHOP.address.line1 && (
                    <div className="flex gap-4">
                      <dt className="w-20 shrink-0 font-mono text-2xs uppercase tracking-wider text-muted-foreground">
                        Shop
                      </dt>
                      <dd className="text-sm font-medium">
                        {SHOP.address.line1}
                        {SHOP.address.city && <>, {SHOP.address.city}</>}
                        {SHOP.address.pincode && <> — {SHOP.address.pincode}</>}
                      </dd>
                    </div>
                  )}

                  <div className="flex gap-4">
                    <dt className="w-20 shrink-0 font-mono text-2xs uppercase tracking-wider text-muted-foreground">
                      Hours
                    </dt>
                    <dd className="text-sm font-medium">{SHOP.hours}</dd>
                  </div>
                </dl>
              </Reveal>

              <Reveal delay={0.3}>
                <div className="mt-8 flex flex-wrap gap-3">
                  <a
                    href={telHref(SHOP.phones[0])}
                    className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                  >
                    <Phone aria-hidden />
                    Call now
                  </a>
                  {mapsEnabled && (
                    <a
                      href={SHOP.mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                    >
                      <MapPin aria-hidden />
                      Directions
                    </a>
                  )}
                  <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                    <Clock className="size-4" aria-hidden />
                    Usually replies the same day
                  </span>
                </div>
              </Reveal>
            </div>

            <Reveal direction="left" delay={0.1}>
              {/* Not a <form>: there is nothing to POST. The inputs compose a
                  message and the links hand it to WhatsApp or the mail client. */}
              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input
                    label="Your name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    autoComplete="name"
                    placeholder="Name"
                  />
                  <Input
                    label="Phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    autoComplete="tel"
                    placeholder="98xxx xxxxx"
                  />
                </div>
                <Input
                  label="Site or area"
                  value={site}
                  onChange={(e) => setSite(e.target.value)}
                  placeholder="Where is the material going?"
                />
                <Textarea
                  label="What do you need?"
                  rows={5}
                  value={requirement}
                  onChange={(e) => setRequirement(e.target.value)}
                  placeholder={'e.g.\n10 bags Birla putty 40 kg\n20 pcs 4" UPVC pipe\n2 nos manhole cover 24x24'}
                />

                <a
                  href={ready ? waHref : undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-disabled={!ready}
                  className={cn(
                    buttonVariants({ size: "lg" }),
                    "w-full bg-[#25D366] text-black hover:bg-[#1eb855]",
                    !ready && "pointer-events-none opacity-50",
                  )}
                >
                  <MessageCircle aria-hidden />
                  Send on WhatsApp
                </a>

                {emailEnabled && (
                  <a
                    href={ready ? mailHref : undefined}
                    aria-disabled={!ready}
                    className={cn(
                      buttonVariants({ variant: "outline", size: "lg" }),
                      "w-full",
                      !ready && "pointer-events-none opacity-50",
                    )}
                  >
                    <Mail aria-hidden />
                    Send by email
                  </a>
                )}

                <p className="text-center text-2xs text-muted-foreground">
                  {ready
                    ? "Opens WhatsApp with your message ready — just press send."
                    : "Type what you need above to enable sending."}
                </p>
              </div>
            </Reveal>
          </div>
        </div>
      </div>
    </section>
  );
}
