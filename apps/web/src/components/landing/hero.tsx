import Image from "next/image";
import Link from "next/link";
import { ArrowRight, CheckCircle2, ShieldCheck, Sparkles, Truck } from "lucide-react";

/** High-impact local-commerce hero; search remains in the sticky header. */
export function Hero() {
  return (
    <section className="relative overflow-hidden bg-[#f2f5f9] px-3 pb-5 pt-3 sm:px-0 sm:pb-12 sm:pt-6">
      <div className="pointer-events-none absolute -left-32 top-8 size-80 rounded-full bg-[#dfe9d8]/60 blur-3xl" aria-hidden />
      <div className="container-page relative">
        <div className="group relative min-h-[400px] overflow-hidden rounded-[1.25rem] bg-[#132017] text-white shadow-[0_18px_45px_rgba(24,38,25,0.18)] sm:min-h-[580px] sm:rounded-[1.75rem]">
          <Image
            src="https://images.unsplash.com/photo-1581783898377-1c85bf937427?q=88&w=1800&auto=format&fit=crop"
            alt="Craftsperson working with professional hardware tools"
            fill
            priority
            sizes="(min-width: 1280px) 1280px, 100vw"
            className="object-cover object-center transition-transform duration-[1400ms] ease-[--ease-out-expo] group-hover:scale-[1.025]"
          />
          <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(10,18,12,0.93)_0%,rgba(10,18,12,0.76)_45%,rgba(10,18,12,0.1)_100%)]" />
          <div className="absolute inset-0 bg-[linear-gradient(0deg,rgba(8,14,9,0.75)_0%,transparent_48%)]" />

          <div className="relative z-10 flex min-h-[400px] flex-col justify-between px-5 py-5 sm:min-h-[580px] sm:px-10 sm:py-10 lg:px-12">
            <div className="inline-flex w-fit items-center gap-2 rounded-full border border-white/20 bg-black/20 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.1em] backdrop-blur-md sm:px-3.5 sm:py-2 sm:text-[11px]">
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#bfe58e] opacity-70" />
                <span className="relative inline-flex size-2 rounded-full bg-[#c7ed91]" />
              </span>
              Delivering across Gurugram
            </div>

            <div className="max-w-3xl pb-2">
              <p className="mb-3 hidden items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-[#d4f0aa] sm:flex">
                <Sparkles className="size-3.5" /> Your project starts here
              </p>
              <h1 className="text-[2.55rem] font-black leading-[0.92] tracking-[-0.052em] text-white sm:text-[clamp(2.8rem,6.3vw,5.9rem)] sm:leading-[0.88]">
                Build better.
                <span className="mt-2 block text-[#d9ef9d]">Get it today.</span>
              </h1>
              <p className="mt-4 max-w-xl text-sm font-medium leading-relaxed text-white/78 sm:mt-6 sm:text-lg">
                Hardware, sanitaryware and building supplies—fairly priced and delivered locally.
              </p>
              <div className="mt-5 flex flex-wrap gap-3 sm:mt-8">
                <Link href="/products" className="group/cta inline-flex h-12 items-center gap-2.5 rounded-xl bg-[#d9ef9d] px-6 text-sm font-black text-[#172014] shadow-[0_10px_30px_rgba(217,239,157,0.18)] transition hover:-translate-y-0.5 hover:bg-white">
                  Explore products <ArrowRight className="size-4 transition-transform group-hover/cta:translate-x-1" />
                </Link>
                <Link href="/bulk-orders" className="hidden h-12 items-center rounded-xl border border-white/30 bg-white/10 px-6 text-sm font-bold text-white backdrop-blur-sm transition hover:bg-white hover:text-[#172014] sm:inline-flex">
                  Get a bulk quote
                </Link>
              </div>
              <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 border-t border-white/15 pt-4 text-[11px] font-semibold text-white/70 sm:mt-9 sm:gap-x-6 sm:gap-y-3 sm:pt-5 sm:text-xs">
                <span className="flex items-center gap-2"><ShieldCheck className="size-4 text-[#d9ef9d]" /> Genuine brands</span>
                <span className="flex items-center gap-2"><Truck className="size-4 text-[#d9ef9d]" /> Local delivery</span>
                <span className="hidden items-center gap-2 sm:flex"><CheckCircle2 className="size-4 text-[#d9ef9d]" /> GST billing</span>
              </div>
            </div>
          </div>
        </div>

      </div>
    </section>
  );
}
