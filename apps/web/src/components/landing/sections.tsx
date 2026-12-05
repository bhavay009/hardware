"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ClipboardPaste, Droplets, FileSpreadsheet, Hammer, HardHat, Mic, Sparkles, Wrench, Zap } from "lucide-react";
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
    <section id={id} className={cn("scroll-mt-24 py-12 sm:py-28", className)}>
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
    title: "Add Your Items",
    body: "Choose the correct size, unit and quantity for your list.",
  },
  {
    n: "03",
    title: "Confirm & Deliver",
    body: "We confirm stock, final amount and your Gurugram delivery slot.",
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
    <Section id="categories" className="bg-[#f2f5f9] !py-8 sm:!py-10">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <SectionHead
          eyebrow="Shop by category"
          title="What do you need today?"
        />
        <Reveal delay={0.2}>
          <Link href="/products" className={cn(buttonVariants({ variant: "outline" }))}>
            Browse all
            <ArrowRight className="size-4" />
          </Link>
        </Reveal>
      </div>

      {isLoading ? (
        <div className="mt-8 grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-8">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-36 animate-pulse rounded-[--radius-lg] bg-muted" />
          ))}
        </div>
      ) : shown.length === 0 ? null : (
        <Stagger className="mt-6 grid auto-cols-[31%] grid-flow-col gap-3 overflow-x-auto pb-2 sm:mt-8 sm:grid-cols-4 sm:grid-flow-row sm:overflow-visible sm:pb-0 lg:grid-cols-8" gap={0.035}>
          {shown.map((c, i) => (
            <StaggerItem key={c.id}>
              <Link
                href={`/products?categoryId=${c.id}`}
                className="group block h-full text-center"
              >
                <div className="relative mx-auto aspect-square w-full overflow-hidden rounded-2xl border border-[#e0e6df] bg-white shadow-[0_2px_8px_rgba(30,45,30,0.04)]">
                  <Image
                    src={categoryImage(c, i)}
                    alt={c.name}
                    fill
                    sizes="(min-width: 1024px) 12vw, (min-width: 640px) 25vw, 33vw"
                    className="object-cover transition-transform duration-500 ease-[--ease-out-expo] group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/35 to-transparent" />
                </div>
                <div className="px-1 pt-2.5">
                  <p className="line-clamp-2 text-xs font-semibold leading-tight text-foreground sm:text-sm">
                    {c.name}
                  </p>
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
  // Both shelves are live catalogue queries. `relevance` uses the backend's
  // featured + sold-count ordering; no product is labelled a bestseller based
  // on invented merchandising data.
  const popularQuery = useProducts({ limit: 6, inStock: "true", sort: "relevance" });
  const newQuery = useProducts({ limit: 6, inStock: "true", sort: "newest" });
  const popular = (popularQuery.data?.data ?? []).slice(0, 6);
  const arrivals = (newQuery.data?.data ?? []).slice(0, 6);
  const isLoading = popularQuery.isLoading || newQuery.isLoading;

  if (!isLoading && popular.length === 0 && arrivals.length === 0) return null;

  return (
    <Section id="products" className="bg-[#f2f5f9] !py-10 sm:!py-14">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <SectionHead
          eyebrow="Available from the shop"
          title="Popular in Gurugram"
          body="Browse live products and add what you need to your list."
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
        <Stagger className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-6" gap={0.04}>
          {popular.map((p, index) => (
            <StaggerItem key={p.id} className={index > 3 ? "hidden sm:block" : undefined}>
              <ProductCard product={p} />
            </StaggerItem>
          ))}
        </Stagger>
      )}

      {!isLoading && arrivals.length > 0 && (
        <div className="mt-16 hidden border-t border-border pt-10 sm:block">
          <div className="flex items-center justify-between gap-4">
            <div>
              <Eyebrow>Fresh in the catalogue</Eyebrow>
              <h3 className="mt-3 font-display text-2xl font-semibold tracking-tight">New arrivals</h3>
            </div>
            <Link href="/products?sort=newest" className="text-sm font-medium underline decoration-border-strong underline-offset-4 hover:text-accent-text">
              See all
            </Link>
          </div>
          <Stagger className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-6" gap={0.04}>
            {arrivals.map((product) => (
              <StaggerItem key={product.id}>
                <ProductCard product={product} />
              </StaggerItem>
            ))}
          </Stagger>
        </div>
      )}
    </Section>
  );
}

/* ── Shop by profession ────────────────────────────────────────────────── */

const PROFESSIONS = [
  { label: "Plumber", detail: "Pipes, taps & fittings", query: "pipe fitting", icon: Droplets },
  { label: "Electrician", detail: "Wires, switches & tools", query: "electrical", icon: Zap },
  { label: "Carpenter", detail: "Fittings, adhesives & tools", query: "furniture fitting", icon: Hammer },
  { label: "Contractor", detail: "Site essentials & bulk supply", query: "construction", icon: HardHat },
  { label: "Fabricator", detail: "Fasteners, cutting & safety", query: "fastener", icon: Wrench },
] as const;

export function ShopByProfession() {
  return (
    <Section className="bg-white !py-12 sm:!py-16">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <SectionHead eyebrow="Built for the trade" title="Shop by profession" body="Start with the work you do—we’ll show the materials that usually go with it." />
        <Link href="/list" className="text-sm font-bold text-accent-text hover:underline">Have a full list? Send it →</Link>
      </div>
      <div className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-5">
        {PROFESSIONS.map(({ label, detail, query, icon: Icon }) => (
          <Link key={label} href={`/products?search=${encodeURIComponent(query)}`} className="group rounded-2xl border border-[#e1e6df] bg-[#f7f9f5] p-4 transition hover:-translate-y-0.5 hover:border-[#bcd2b7] hover:bg-white hover:shadow-[0_12px_30px_rgba(30,55,30,0.08)]">
            <span className="grid size-10 place-items-center rounded-xl bg-white text-[#4f9344] shadow-sm transition group-hover:bg-[#4f9344] group-hover:text-white"><Icon className="size-5" /></span>
            <h3 className="mt-4 text-sm font-black text-[#1e281f]">{label}</h3>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{detail}</p>
          </Link>
        ))}
      </div>
    </Section>
  );
}

export function QuickMaterialList() {
  return (
    <section className="bg-[#eaf2e6] py-5 sm:py-10">
      <div className="container-page">
        <div className="flex flex-col gap-5 rounded-[1.25rem] bg-[#18251b] px-5 py-6 text-white shadow-[0_16px_36px_rgba(20,35,22,0.14)] sm:flex-row sm:items-center sm:justify-between sm:px-9 sm:py-7">
          <div className="flex items-start gap-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#d9ef9d] text-[#18251b] sm:size-12 sm:rounded-2xl"><ClipboardPaste className="size-5 sm:size-6" /></span>
            <div><p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#c9e89c] sm:text-xs">Fastest way to order</p><h2 className="mt-1 text-xl font-black tracking-tight text-white sm:text-2xl">Paste your material list</h2><p className="mt-2 text-sm text-white/65 sm:max-w-xl">Add catalogue items or type anything missing. We confirm price and stock.</p></div>
          </div>
          <Link href="/list" className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-white px-6 text-sm font-black text-[#18251b] transition hover:bg-[#d9ef9d]">Order by list <ArrowRight className="size-4" /></Link>
        </div>
      </div>
    </section>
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
          Try smart product search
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
