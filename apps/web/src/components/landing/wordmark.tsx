import { cn } from "@/lib/utils";
import { SHOP } from "@/config/shop";

/**
 * The shop's wordmark, in one place so the nav and the footer can never drift.
 *
 * "Shree Luxmi" is set in the display face with "Sanitary & Hardware" beneath in
 * small caps — the same hierarchy the painted signboard uses, so the site reads
 * as the same business rather than a different brand.
 */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <span className="grid size-9 shrink-0 place-items-center rounded-[--radius-sm] bg-accent text-accent-foreground">
        {/* A tap and a pipe run — sanitary + hardware in one mark. */}
        <svg viewBox="0 0 24 24" className="size-5" fill="none" aria-hidden>
          <path
            d="M4 20h16M7 20v-5a5 5 0 0 1 5-5h3M15 7.5h4M17 6v3"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <span className="flex flex-col leading-none">
        <span className="font-display text-lg font-semibold tracking-tight">
          Shree <span className="text-accent">Luxmi</span>
        </span>
        <span className="mt-1 font-mono text-[0.6rem] uppercase tracking-[0.18em] text-muted-foreground">
          Sanitary &amp; Hardware
        </span>
      </span>
      <span className="sr-only">{SHOP.name}</span>
    </span>
  );
}
