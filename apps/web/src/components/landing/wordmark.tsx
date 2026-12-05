import { cn } from "@/lib/utils";
import { SHOP } from "@/config/shop";

/** Compact, typography-led mark shared by the storefront and footer. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("group flex items-center gap-2.5 sm:gap-3", className)}>
      <span className="relative grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-[#17251b] shadow-[0_6px_18px_rgba(23,37,27,0.18)] transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:-rotate-3 group-hover:scale-105 sm:size-11 sm:rounded-xl">
        <span className="absolute -right-3 -top-3 size-7 rotate-45 bg-[#d9ef9d]" aria-hidden />
        <span className="absolute bottom-1 left-1 h-1 w-3 rounded-full bg-[#d9ef9d] sm:bottom-1.5 sm:left-1.5 sm:w-4" aria-hidden />
        <span className="relative font-display text-[1.05rem] font-black tracking-[-0.12em] text-white">
          S<span className="text-[#d9ef9d]">L</span>
        </span>
      </span>
      <span className="flex flex-col leading-none">
        <span className="font-display text-[0.92rem] font-black uppercase tracking-[-0.035em] text-foreground sm:text-lg">
          <span className="text-[#4f9344]">Shree</span>{" "}
          <span>Luxmi</span>
        </span>
        <span className="mt-1 flex items-center gap-1.5 sm:mt-1.5 sm:gap-2">
          <span className="h-0.5 w-4 rounded-full bg-[#4f9344]" aria-hidden />
          <span className="font-sans text-[0.5rem] font-extrabold uppercase tracking-[0.12em] text-muted-foreground sm:text-[0.58rem] sm:tracking-[0.17em]">
            Sanitary &amp; Hardware
          </span>
        </span>
      </span>
      <span className="sr-only">{SHOP.name}</span>
    </span>
  );
}
