import { cn } from "@/lib/utils";
import { SHOP } from "@/config/shop";

/** Compact, typography-led mark shared by the storefront and footer. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("group flex items-center gap-3", className)}>
      <span className="relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-[#17251b] shadow-[0_6px_18px_rgba(23,37,27,0.18)] transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:-rotate-3 group-hover:scale-105">
        <span className="absolute -right-3 -top-3 size-7 rotate-45 bg-[#d9ef9d]" aria-hidden />
        <span className="absolute bottom-1.5 left-1.5 h-1 w-4 rounded-full bg-[#d9ef9d]" aria-hidden />
        <span className="relative font-display text-[1.05rem] font-black tracking-[-0.12em] text-white">
          S<span className="text-[#d9ef9d]">L</span>
        </span>
      </span>
      <span className="flex flex-col leading-none">
        <span className="font-display text-[1.08rem] font-black uppercase tracking-[-0.035em] text-foreground sm:text-lg">
          <span className="text-[#4f9344]">Shree</span>{" "}
          <span>Luxmi</span>
        </span>
        <span className="mt-1.5 flex items-center gap-2">
          <span className="h-0.5 w-4 rounded-full bg-[#4f9344]" aria-hidden />
          <span className="font-sans text-[0.58rem] font-extrabold uppercase tracking-[0.17em] text-muted-foreground">
            Sanitary &amp; Hardware
          </span>
        </span>
      </span>
      <span className="sr-only">{SHOP.name}</span>
    </span>
  );
}
