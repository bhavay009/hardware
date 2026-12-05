import Image from "next/image";
import Link from "next/link";
import { ArrowRight, CheckCircle2, ShieldCheck, Sparkles, Truck } from "lucide-react";

/** High-impact local-commerce hero; search remains in the sticky header. */
export function Hero() {
  return (
    <section className="relative overflow-hidden bg-[#f2f5f9] px-3 pb-8 pt-4 sm:px-0 sm:pb-12 sm:pt-6">
      <div className="pointer-events-none absolute -left-32 top-8 size-80 rounded-full bg-[#dfe9d8]/60 blur-3xl" aria-hidden />
      <div className="container-page relative">
        <div className="group relative min-h-[500px] overflow-hidden rounded-[1.75rem] bg-[#132017] text-white shadow-[0_28px_70px_rgba(24,38,25,0.2)] sm:min-h-[580px]">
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

          <div className="relative z-10 flex min-h-[500px] flex-col justify-between px-6 py-7 sm:min-h-[580px] sm:px-10 sm:py-10 lg:px-12">
            <div className="inline-flex w-fit items-center gap-2 rounded-full border border-white/20 bg-black/20 px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.12em] backdrop-blur-md">
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#bfe58e] opacity-70" />
                <span className="relative inline-flex size-2 rounded-full bg-[#c7ed91]" />
              </span>
              Delivering across Gurugram
            </div>

            <div className="max-w-3xl pb-2">
              <p className="mb-4 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-[#d4f0aa]">
                <Sparkles className="size-3.5" /> Your project starts here
              </p>
              <h1 className="text-[clamp(2.8rem,6.3vw,5.9rem)] font-black leading-[0.88] tracking-[-0.058em] text-white">
                Build better.
                <span className="mt-2 block text-[#d9ef9d]">Get it today.</span>
              </h1>
              <p className="mt-6 max-w-xl text-sm font-medium leading-relaxed text-white/78 sm:text-lg">
                Trusted hardware, sanitaryware and building supplies—expertly sourced, fairly priced, and delivered to your site.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href="/products" className="group/cta inline-flex h-12 items-center gap-2.5 rounded-xl bg-[#d9ef9d] px-6 text-sm font-black text-[#172014] shadow-[0_10px_30px_rgba(217,239,157,0.18)] transition hover:-translate-y-0.5 hover:bg-white">
                  Explore products <ArrowRight className="size-4 transition-transform group-hover/cta:translate-x-1" />
                </Link>
                <Link href="/bulk-orders" className="inline-flex h-12 items-center rounded-xl border border-white/30 bg-white/10 px-6 text-sm font-bold text-white backdrop-blur-sm transition hover:bg-white hover:text-[#172014]">
                  Get a bulk quote
                </Link>
              </div>
              <div className="mt-9 flex flex-wrap gap-x-6 gap-y-3 border-t border-white/15 pt-5 text-xs font-semibold text-white/70">
                <span className="flex items-center gap-2"><ShieldCheck className="size-4 text-[#d9ef9d]" /> Genuine brands</span>
                <span className="flex items-center gap-2"><Truck className="size-4 text-[#d9ef9d]" /> Local delivery</span>
                <span className="flex items-center gap-2"><CheckCircle2 className="size-4 text-[#d9ef9d]" /> GST billing</span>
              </div>
            </div>
          </div>
        </div>

      </div>
    </section>
  );
}
