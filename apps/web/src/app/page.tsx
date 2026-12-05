import { Suspense } from "react";
import { ScrollProgress } from "@/components/motion";
import { StoreHeader } from "@/components/storefront/header";
import { EnquiryDrawer } from "@/components/storefront/cart-drawer";
import { MobileActionBar } from "@/components/storefront/mobile-action-bar";
import { ChatWidget } from "@/components/ai/chat-widget";
import { Hero } from "@/components/landing/hero";
import { WhyChooseUs } from "@/components/landing/assurances";
import {
  AiSection,
  Brands,
  BulkOrdersTeaser,
  Categories,
  Faq,
  HowItWorks,
  Products,
  QuickMaterialList,
  Reviews,
  ShopByProfession,
} from "@/components/landing/sections";
import { Contact } from "@/components/landing/contact";
import { Footer } from "@/components/landing/footer";

/**
 * The shop's home page.
 *
 * Uses the same `StoreHeader` as the rest of the storefront rather than its own
 * marketing nav — one header everywhere means the search box, category menu and
 * enquiry list behave identically on every page, and there is only one thing to
 * restyle. The drawer and chat widget are mounted here too, since this page sits
 * outside the (storefront) route group that normally provides them.
 *
 * Ordered the way a customer decides: what do you sell → how it works → are
 * you real (the shop photos, the brands, what other customers say) → easier
 * ways to ask → bulk pricing → the usual questions → how to reach you.
 */
export default function LandingPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <ScrollProgress />
      <Suspense fallback={<div className="h-[168px]" />}>
        <StoreHeader />
      </Suspense>
      <main id="main" className="flex-1 pb-14 lg:pb-0">
        <Hero />
        <Categories />
        <Products />
        <QuickMaterialList />
        <div className="hidden sm:contents">
          <ShopByProfession />
        </div>
        <WhyChooseUs />
        <div className="hidden sm:contents">
          <Brands />
          <HowItWorks />
          <Reviews />
          <AiSection />
          <BulkOrdersTeaser />
          <Faq />
          <Contact />
        </div>
      </main>
      <Footer />
      <EnquiryDrawer />
      <MobileActionBar />
      <ChatWidget />
    </div>
  );
}
