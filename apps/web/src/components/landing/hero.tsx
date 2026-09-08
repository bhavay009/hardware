"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { motion } from "framer-motion";
import { Reveal } from "@/components/motion";
import { buttonVariants } from "@/components/ui";
import { cn } from "@/lib/utils";

const EASE = [0.16, 1, 0.3, 1] as const;

/** Each line reveals independently, like the rest of the site's display type. */
const HEADLINE = ["WE SUPPLY.", "YOU BUILD.", "WE DELIVER."];

/**
 * Hero — split-screen editorial layout.
 *
 * Left: the stacked display headline, supporting copy and the two CTAs a
 * visitor actually needs (browse the catalogue, or ask for a quote). Right: a
 * single large, premium photograph — a moody, organised workshop rather than a
 * stock "smiling salesperson" shot — framed with a hairline border rather than
 * a heavy shadow, in keeping with the site's flat, editorial surface language.
 *
 * On mobile the grid stacks in DOM order, so the headline and primary CTA sit
 * above the photograph rather than forcing a scroll past a full-bleed image
 * before the visitor sees what to do.
 */
export function Hero() {
  return (
    <section id="top" className="relative overflow-hidden bg-background">
      <div className="container-page py-14 sm:py-20 lg:py-24">
        <div className="grid items-center gap-12 md:grid-cols-2 md:gap-10 lg:gap-16">
          {/* ── Copy ── */}
          <div className="relative z-10">
            <h1 className="font-display text-display-lg font-bold uppercase tracking-tight text-foreground">
              {HEADLINE.map((line, i) => (
                <span key={line} className="block overflow-hidden pb-[0.05em]">
                  <motion.span
                    className="block"
                    initial={{ y: "110%" }}
                    animate={{ y: 0 }}
                    transition={{ duration: 0.9, delay: 0.06 + i * 0.09, ease: EASE }}
                  >
                    {line}
                  </motion.span>
                </span>
              ))}
            </h1>

            <Reveal delay={0.4}>
              <p className="mt-6 max-w-md text-base leading-relaxed text-muted-foreground sm:text-lg">
                Quality hardware, tools and construction essentials sourced from
                trusted brands and delivered to your doorstep.
              </p>
            </Reveal>

            <Reveal delay={0.5}>
              <div className="mt-9 flex flex-wrap items-center gap-4">
                <Link href="/products" className={cn(buttonVariants({ variant: "primary", size: "lg" }))}>
                  Explore Products
                  <ArrowRight aria-hidden className="size-4" />
                </Link>
                <Link href="/list" className={cn(buttonVariants({ variant: "outline", size: "lg" }))}>
                  Request a Quote
                  <ArrowRight aria-hidden className="size-4" />
                </Link>
              </div>
            </Reveal>
          </div>

          {/* ── Photograph ── */}
          <Reveal direction="right" delay={0.25} className="relative">
            <div className="relative aspect-[4/5] w-full overflow-hidden border border-border p-2 sm:aspect-[5/6] md:aspect-[4/5]">
              <div className="relative h-full w-full overflow-hidden">
                <Image
                  src="https://images.unsplash.com/photo-1530124566582-a618bc2615dc?q=80&w=1400&auto=format&fit=crop"
                  alt="Hand tools organised on a workshop wall"
                  fill
                  priority
                  sizes="(min-width: 768px) 45vw, 100vw"
                  className="object-cover"
                />
                {/* A caption plate, not a decoration — the same accent-rule +
                    tracked-caps device as `Eyebrow`, carried onto the photo so
                    it reads as a credited plate rather than a stock image. */}
                <div
                  className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/55 to-transparent"
                  aria-hidden
                />
                <div className="absolute bottom-4 left-4 flex items-center gap-2">
                  <span className="h-px w-4 bg-accent" aria-hidden />
                  <span className="font-mono text-2xs uppercase tracking-[0.18em] text-white">
                    Behind the counter
                  </span>
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
