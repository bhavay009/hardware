import { cn } from "@/lib/utils";
import { SHOP } from "@/config/shop";

/**
 * The shop's wordmark, in one place so the nav and the footer can never drift.
 *
 * "Shree" (a common honorific on Indian shop signage — "Shri", "M/s") is set
 * lighter and muted; "Luxmi" carries the actual name and takes the full
 * display weight. The tagline below borrows the site's own "eyebrow" device
 * (a short accent rule + tracked mono caps — see components/ui `Eyebrow`)
 * rather than inventing a second treatment, so the mark and the body of the
 * site read as one system.
 */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("group flex items-center gap-3", className)}>
      <span className="grid size-10 shrink-0 place-items-center rounded-[--radius-sm] bg-accent text-accent-foreground transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:-rotate-6">
        {/* A pipe run turning into a tap, ending in a single drop — sanitary +
            hardware in one mark. Right-angled strokes with rounded joins read
            as a fitting rather than a decorative squiggle. */}
        <svg viewBox="0 0 24 24" className="size-6" fill="none" aria-hidden>
          <path
            d="M6.5 4.5v4a2 2 0 0 0 2 2h6a2 2 0 0 1 2 2v2.5"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M16.5 15.6c1.05 1.2 1.55 2.05 1.55 2.7a1.55 1.55 0 1 1-3.1 0c0-.65.5-1.5 1.55-2.7Z"
            fill="currentColor"
          />
        </svg>
      </span>
      <span className="flex flex-col leading-none">
        <span className="font-display text-lg tracking-tight">
          <span className="font-medium text-muted-foreground">Shree</span>{" "}
          <span className="font-bold text-foreground">Luxmi</span>
        </span>
        <span className="mt-1.5 flex items-center gap-1.5">
          <span className="h-px w-3 bg-accent" aria-hidden />
          <span className="font-mono text-[0.6rem] uppercase tracking-[0.2em] text-muted-foreground">
            Sanitary &amp; Hardware
          </span>
        </span>
      </span>
      <span className="sr-only">{SHOP.name}</span>
    </span>
  );
}
