import { Eyebrow } from "@/components/ui";
import { Reveal, Stagger, StaggerItem } from "@/components/motion";

/**
 * Why Choose Us.
 *
 * Deliberately not an icon-card grid — four numbered lines set in type, the
 * signature move of this design language (see `Eyebrow`) rather than the
 * icon-in-a-circle pattern most storefronts default to. Every claim here is
 * one the shop can stand behind: no invented ratings or "since 19xx" figures.
 */

const ITEMS = [
  {
    n: "01",
    title: "Trusted Products",
    body: "Quality brands and genuine materials.",
  },
  {
    n: "02",
    title: "Better Pricing",
    body: "Competitive pricing for every order.",
  },
  {
    n: "03",
    title: "Local Delivery",
    body: "Convenient delivery across our service areas.",
  },
  {
    n: "04",
    title: "Expert Help",
    body: "Tell us what you're building and we'll help you find what you need.",
  },
] as const;

export function WhyChooseUs() {
  return (
    <section className="border-b border-border bg-background py-12 sm:py-28">
      <div className="container-page">
        <Reveal>
          <Eyebrow>Why Choose Us</Eyebrow>
        </Reveal>

        <Stagger className="mt-7 grid grid-cols-2 gap-x-5 gap-y-7 sm:mt-12 sm:gap-x-8 sm:gap-y-12 lg:grid-cols-4" gap={0.08}>
          {ITEMS.map((item) => (
            <StaggerItem key={item.n}>
              <div className="border-t border-border pt-4 sm:pt-6">
                <p className="font-mono text-2xs text-muted-foreground">{item.n}</p>
                <p className="mt-3 font-display text-lg font-semibold tracking-tight sm:text-xl">
                  {item.title}
                </p>
                <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground sm:mt-2 sm:text-sm">{item.body}</p>
              </div>
            </StaggerItem>
          ))}
        </Stagger>
      </div>
    </section>
  );
}
