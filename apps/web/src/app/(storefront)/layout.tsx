import { Suspense } from "react";
import { StoreHeader } from "@/components/storefront/header";
import { EnquiryDrawer } from "@/components/storefront/cart-drawer";
import { MobileActionBar } from "@/components/storefront/mobile-action-bar";
import { ChatWidget } from "@/components/ai/chat-widget";
import { Footer } from "@/components/landing/footer";

/**
 * The header reads `useSearchParams`, which opts any route using it into
 * client-side rendering unless it sits behind a Suspense boundary. Wrapping it
 * here keeps the *pages* statically renderable while the header hydrates.
 */
export default function StorefrontLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <Suspense fallback={<div className="h-[104px] border-b border-border" />}>
        <StoreHeader />
      </Suspense>
      {/* pb-14 reserves the fixed action bar's height on phones so the last
          element on a page is never trapped underneath it. */}
      <main id="main" className="flex-1 pb-14 lg:pb-0">
        {children}
      </main>
      <Footer />
      <EnquiryDrawer />
      <MobileActionBar />
      <ChatWidget />
    </div>
  );
}
