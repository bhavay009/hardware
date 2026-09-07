"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, FileSpreadsheet, Mic, Sparkles } from "lucide-react";
import { Badge, Button, Card, Eyebrow, Accordion, AccordionItem, buttonVariants } from "@/components/ui";
import { CountUp, Reveal, Stagger, StaggerItem, TextReveal } from "@/components/motion";
import { FAQS } from "@/data/landing";
import { SHOP } from "@/config/shop";
import { useBrands, useCategories, useProducts, useTestimonials } from "@/hooks";
import { ProductCard } from "@/components/storefront/catalog";
import { cn } from "@/lib/utils";
import { categoryImage } from "@/lib/category-image";

/* ── Shared section shell ──────────────────────────────────────────────── */

function Section({
  id,
  children,
  className,
}: {
  id?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section id={id} className={cn("scroll-mt-24 py-20 sm:py-28", className)}>
      <div className="container-page">{children}</div>
    </section>
  );
}

function SectionHead({
  eyebrow,
  title,
  body,
  align = "left",
}: {
  eyebrow: string;
  title: string;
  body?: string;
  align?: "left" | "center";
}) {
  return (
    <div className={cn("max-w-2xl", align === "center" && "mx-auto text-center")}>
      <Reveal>
        <Eyebrow className={align === "center" ? "justify-center" : undefined}>{eyebrow}</Eyebrow>
      </Reveal>
      <TextReveal
        text={title}
        as="h2"
        delay={0.05}
        className="mt-3 font-display text-display-sm font-bold uppercase tracking-tight"
      />
      {body && (
        <Reveal delay={0.15}>
          <p className="mt-4 text-base leading-relaxed text-muted-foreground">{body}</p>
        </Reveal>
      )}
    </div>
  );
}

/* ── How It Works ───────────────────────────────────────────────────────── */

const STEPS = [
  {
    n: "01",
    title: "Browse",
    body: "Explore our hardware and construction products.",
  },
  {
    n: "02",
    title: "Build Your Quote",
    body: "Add products and quantities to your quotation.",
  },
  {
    n: "03",
    title: "We Deliver",
    body: "Receive your quotation and get your order delivered.",
  },
] as const;

export function HowItWorks() {
  return (
    <Section id="how-it-works">
      <SectionHead eyebrow="How it works" title="GET WHAT YOU NEED, WITHOUT THE RUNAROUND." />

      <Stagger className="mt-14 grid gap-0 sm:grid-cols-3" gap={0.1}>
        {STEPS.map((step, i) => (
          <StaggerItem key={step.n}>
            <div
              className={cn(
                "flex h-full flex-col gap-4 border-t border-border py-8 pr-6",
                i > 0 && "sm:border-l sm:pl-8",
              )}
            >
              <p className="font-mono text-3xl text-accent-text sm:text-4xl">{step.n}</p>
              <p className="font-display text-xl font-bold uppercase tracking-tight">
                {step.title}
              </p>
              <p className="text-sm leading-relaxed text-muted-foreground">{step.body}</p>
            </div>
          </StaggerItem>
        ))}
      </Stagger>
    </Section>
  );
}

/* ── Categories ─────────────────────────────────────────────────────────── */

export function Categories() {
  // Live from the API: this is the shop's real catalogue, so a category added
  // in the admin appears here without a deploy.
  const { data: categories, isLoading } = useCategories();
  const shown = (categories?.data ?? []).filter((c) => c.depth === 0).slice(0, 8);

  return (
    <Section id="categories" className="bg-surface-sunken">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <SectionHead
          eyebrow="What we stock"
          title="EVERYTHING YOU NEED TO BUILD."
          body="Browse the full catalogue by category, or ask us for anything you do not see."
        />
        <Reveal delay={0.2}>
          <Link href="/products" className={cn(buttonVariants({ variant: "outline" }))}>
            Browse all
            <ArrowRight className="size-4" />
          </Link>
        </Reveal>
      </div>

      {isLoading ? (
        <div className="mt-14 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-64 animate-pulse border border-border bg-muted" />
          ))}
        </div>
      ) : shown.length === 0 ? null : (
        <Stagger
          className="mt-14 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4 lg:auto-rows-[220px]"
          gap={0.05}
        >
          {shown.map((c, i) => (
            <StaggerItem
              key={c.id}
              className={cn(i % 5 === 0 && "col-span-2 row-span-2")}
            >
              <Link
                href={`/products?categoryId=${c.id}`}
                className="group relative block h-full min-h-[180px] overflow-hidden border border-border bg-surface"
              >
                <div className="absolute inset-0">
                  <Image
                    src={categoryImage(c, i)}
                    alt={c.name}
                    fill
                    sizes="(min-width: 1024px) 25vw, 50vw"
                    className="object-cover transition-transform duration-700 ease-[--ease-out-expo] group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
                </div>

                <div className="relative flex h-full flex-col justify-end gap-1 p-4 sm:p-5">
                  <p className="font-display text-base font-bold uppercase tracking-tight text-white sm:text-lg">
                    {c.name}
                  </p>
                  <p className="hidden text-xs leading-relaxed text-white/75 sm:block">
                    Everything you need for {c.name.toLowerCase()}.
                  </p>
                  <span className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-white">
                    Explore
                    <ArrowUpRight className="size-3.5 transition-transform duration-300 ease-[--ease-out-expo] group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </span>
                </div>
              </Link>
            </StaggerItem>
          ))}
        </Stagger>
      )}
    </Section>
  );
}

/* ── Products preview ──────────────────────────────────────────────────── */

export function Products() {
  // A teaser strip, not the catalogue — the full grid, filters and sort live
  // on /products, owned by a different part of the app.
  const { data, isLoading } = useProducts({ limit: 4, inStock: "true", sort: "newest" });
  const products = (data?.data ?? []).slice(0, 4);

  if (!isLoading && products.length === 0) return null;

  return (
    <Section id="products">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <SectionHead
          eyebrow="In stock now"
          title="Featured products."
          body="A few of what we carry — the full catalogue is a click away."
        />
        <Reveal delay={0.2}>
          <Link href="/products" className={cn(buttonVariants({ variant: "outline" }))}>
            View all products
            <ArrowRight className="size-4" />
          </Link>
        </Reveal>
      </div>

      {isLoading ? (
        <div className="mt-10 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-72 animate-pulse border border-border bg-muted" />
          ))}
        </div>
      ) : (
        <Stagger className="mt-10 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4" gap={0.06}>
          {products.map((p) => (
            <StaggerItem key={p.id}>
              <ProductCard product={p} />
            </StaggerItem>
          ))}
        </Stagger>
      )}
    </Section>
  );
}

/* ── Why choose us ─────────────────────────────────────────────────────── */
// Moved to components/landing/assurances.tsx (`WhyChooseUs`) — kept as a
// separate file since it is the direct restyle of the old trust strip.

/* ── Brands ─────────────────────────────────────────────────────────────── */

/** First letter of up to two words — "Birla HIL" → "BH", "Astral" → "A". */
function initials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

export function Brands() {
  const { data, isLoading } = useBrands();
  // The live brand list is the real seeded data (with a logoUrl the admin can
  // set); SHOP.brands (read off the shop's own signage) is the fallback if the
  // table is empty when this renders — never an invented brand name either way.
  const brands: Array<{ id: string; name: string; logoUrl: string | null }> =
    !isLoading && (data?.data?.length ?? 0) > 0
      ? data!.data
      : SHOP.brands.map((name) => ({ id: name, name, logoUrl: null }));

  return (
    <section className="border-y border-border bg-surface-sunken py-16 sm:py-20">
      <div className="container-page">
        <Reveal>
          <Eyebrow>Brands we work with</Eyebrow>
        </Reveal>
      </div>

      {/* A logo wall, not a marquee — most brands have no uploaded mark yet,
          so each tile falls back to a monogram rather than an empty gap or a
          wall of plain scrolling text. Hairline dividers come from the 1px
          gap between the border-colored grid and surface-filled tiles. */}
      <div className="container-page mt-10">
        <Stagger
          className="grid grid-cols-3 gap-px overflow-hidden rounded-[--radius-md] border border-border bg-border sm:grid-cols-4 lg:grid-cols-6"
          gap={0.03}
        >
          {brands.map((b) => (
            <StaggerItem key={b.id}>
              <div className="group flex aspect-[3/2] flex-col items-center justify-center gap-2.5 bg-surface-sunken p-4 transition-colors duration-300 hover:bg-surface">
                {b.logoUrl ? (
                  <div className="relative h-8 w-full max-w-24">
                    <Image
                      src={b.logoUrl}
                      alt={b.name}
                      fill
                      sizes="120px"
                      className="object-contain grayscale transition-all duration-300 group-hover:grayscale-0"
                    />
                  </div>
                ) : (
                  <span className="grid size-9 shrink-0 place-items-center rounded-full border border-border-strong font-display text-sm font-bold text-muted-foreground transition-colors duration-300 group-hover:border-accent group-hover:text-accent-text">
                    {initials(b.name)}
                  </span>
                )}
                <span className="line-clamp-1 text-center font-mono text-2xs uppercase tracking-[0.08em] text-muted-foreground">
                  {b.name}
                </span>
              </div>
            </StaggerItem>
          ))}
        </Stagger>
      </div>
    </section>
  );
}

/* ── Reviews ────────────────────────────────────────────────────────────── */

export function Reviews() {
  const { data: featured, isLoading: loadingFeatured } = useTestimonials(true);
  const { data: all, isLoading: loadingAll } = useTestimonials(false);

  const isLoading = loadingFeatured || loadingAll;
  const list = (featured?.data?.length ?? 0) > 0 ? featured!.data : (all?.data ?? []);

  // The testimonials table starts empty by design — never render a fabricated
  // quote, and never render an empty section shell either.
  if (!isLoading && list.length === 0) return null;
  if (isLoading) return null;

  return (
    <Section id="reviews" className="bg-surface-sunken">
      <SectionHead eyebrow="From our customers" title="What people say." align="center" />

      <Stagger className="mt-14 grid gap-10 lg:grid-cols-2" gap={0.1}>
        {list.slice(0, 4).map((t) => {
          const meta = [t.authorRole, t.authorCompany].filter(Boolean).join(" · ");
          return (
            <StaggerItem key={t.id}>
              <figure className="border-t border-border pt-6">
                <blockquote className="font-display text-xl font-medium italic leading-snug tracking-tight sm:text-2xl">
                  &ldquo;{t.quote}&rdquo;
                </blockquote>
                <figcaption className="mt-5 text-sm">
                  <span className="font-semibold text-foreground">— {t.authorName}</span>
                  {meta && <span className="text-muted-foreground"> · {meta}</span>}
                </figcaption>
              </figure>
            </StaggerItem>
          );
        })}
      </Stagger>
    </Section>
  );
}

/* ── AI assistant teaser ───────────────────────────────────────────────── */

const AI_FEATURES = [
  {
    icon: Sparkles,
    label: "Search in plain words",
    title: "“pipe for kitchen sink”",
    body: "You do not need the exact product name. Describe the job and the right fittings come up.",
  },
  {
    icon: Mic,
    label: "Speak your list",
    title: "“10 bags cement, 5 TMT bar”",
    body: "Say the order the way you would at the counter and it becomes a list you can check and send.",
  },
  {
    icon: FileSpreadsheet,
    label: "Send your estimate",
    title: "A whole BOQ, read in seconds",
    body: "Upload an estimate, BOQ or tender sheet as PDF or Excel and we turn the line items into an enquiry.",
  },
] as const;

export function AiSection() {
  return (
    <Section className="relative overflow-hidden">
      <SectionHead
        eyebrow="Easier ways to ask"
        title="Ask for it the way you would at the counter."
        body="You do not have to know the part number. Describe it, say it, or send a photo of the estimate — we work out the rest and confirm everything with you before quoting."
        align="center"
      />

      <div className="mt-14 grid gap-5 lg:grid-cols-3">
        {AI_FEATURES.map((f, i) => (
          <Reveal key={f.label} delay={i * 0.1}>
            <Card className="h-full p-6">
              <div className="flex items-center gap-2.5">
                <f.icon className="size-4 text-accent-text" aria-hidden />
                <span className="font-mono text-2xs uppercase tracking-[0.16em] text-muted-foreground">
                  {f.label}
                </span>
              </div>
              <p className="mt-5 font-display text-lg font-semibold leading-snug">{f.title}</p>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{f.body}</p>
            </Card>
          </Reveal>
        ))}
      </div>

      <Reveal delay={0.2} className="mt-10 text-center">
        <Link href="/assistant" className={cn(buttonVariants({ variant: "accent" }))}>
          Try the AI assistant
          <ArrowRight className="size-4" />
        </Link>
      </Reveal>
    </Section>
  );
}

/* ── Bulk orders teaser ────────────────────────────────────────────────── */

export function BulkOrdersTeaser() {
  return (
    <section className="border-y border-border bg-foreground py-20 text-background sm:py-28">
      <div className="container-page">
        <Reveal>
          <p className="font-mono text-2xs uppercase tracking-[0.2em] text-background/60">
            Bulk &amp; contractor orders
          </p>
        </Reveal>
        <TextReveal
          text="BUILDING SOMETHING BIG?"
          as="h2"
          delay={0.05}
          className="mt-3 max-w-3xl font-display text-display-sm font-bold uppercase tracking-tight"
        />
        <Reveal delay={0.15}>
          <p className="mt-4 max-w-lg text-base leading-relaxed text-background/70">
            Get competitive pricing for bulk hardware, construction supplies and
            recurring requirements.
          </p>
        </Reveal>
        <Reveal delay={0.25}>
          <Link
            href="/bulk-orders"
            className="mt-8 inline-flex items-center gap-2 border border-background/30 px-7 py-3.5 text-sm font-medium text-background transition-colors hover:bg-background hover:text-foreground"
          >
            Request Bulk Quote
            <ArrowRight className="size-4" />
          </Link>
        </Reveal>
      </div>
    </section>
  );
}

/* ── FAQ ────────────────────────────────────────────────────────────────── */

export function Faq() {
  return (
    <Section id="faq">
      <div className="grid gap-12 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        <div className="lg:sticky lg:top-28 lg:self-start">
          <SectionHead
            eyebrow="Questions"
            title="The things shop owners actually ask."
            body="Still unsure? Talk to someone who has migrated a hardware shop before."
          />
          <Reveal delay={0.2}>
            <Button variant="outline" className="mt-7">
              Talk to us
              <ArrowRight className="size-4" />
            </Button>
          </Reveal>
        </div>

        <Reveal direction="left" delay={0.1}>
          <Accordion className="border-t border-border">
            {FAQS.map((f, i) => (
              <AccordionItem key={f.q} value={String(i)} question={f.q}>
                {f.a}
              </AccordionItem>
            ))}
          </Accordion>
        </Reveal>
      </div>
    </Section>
  );
}

/* ── Final CTA ──────────────────────────────────────────────────────────── */

export function FinalCta() {
  return (
    <Section className="bg-surface-sunken text-center">
      <Reveal>
        <Eyebrow className="justify-center">Get in touch</Eyebrow>
      </Reveal>
      <TextReveal
        text="HAVE A PROJECT?"
        as="h2"
        delay={0.05}
        className="mx-auto mt-3 max-w-3xl font-display text-display-md font-bold uppercase tracking-tight"
      />
      <Reveal delay={0.15}>
        <p className="mx-auto mt-4 max-w-md text-base leading-relaxed text-muted-foreground">
          Tell us what you need. We&rsquo;ll help you source it.
        </p>
      </Reveal>
      <Reveal delay={0.25}>
        <Link href="/list" className={cn(buttonVariants({ variant: "primary", size: "lg" }), "mt-9")}>
          Request a Quote
          <ArrowRight className="size-4" />
        </Link>
      </Reveal>
    </Section>
  );
}

/* Re-exported so CountUp stays available to any section that adopts a stat
   later without another import-path change. */
export { CountUp };
