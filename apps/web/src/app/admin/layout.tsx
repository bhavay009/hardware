"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  BarChart3, Boxes, FileSpreadsheet, LayoutDashboard, LogOut, MapPinned, Menu, MessageSquareQuote,
  Package, ShoppingCart, Tags, Truck, Users, X,
} from "lucide-react";
import { ThemeToggle } from "@/components/ui";
import { useLogout } from "@/hooks";
import { useAuthStore } from "@/stores/auth-store";
import { PERMISSIONS } from "@/lib/permissions";
import { cn } from "@/lib/utils";

/**
 * Admin shell.
 *
 * Nav items are filtered by permission, so a warehouse user simply does not see
 * the reports section rather than seeing it and getting a 403. This is
 * *affordance* only — every one of these routes is re-checked server-side. UI
 * permission checks make the product coherent; they are not security.
 */

const NAV = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard, permission: PERMISSIONS.REPORT_SALES },
  { href: "/admin/orders", label: "Orders", icon: ShoppingCart, permission: PERMISSIONS.ORDER_READ },
  { href: "/admin/inventory", label: "Inventory", icon: Boxes, permission: PERMISSIONS.STOCK_READ },
  { href: "/admin/purchase-orders", label: "Purchasing", icon: Truck, permission: PERMISSIONS.SUPPLIER_READ },
  { href: "/admin/quotations", label: "Quotations", icon: FileSpreadsheet, permission: PERMISSIONS.QUOTATION_READ },
  { href: "/admin/customers", label: "Customers", icon: Users, permission: PERMISSIONS.CUSTOMER_READ },
  { href: "/admin/reports", label: "Reports", icon: BarChart3, permission: PERMISSIONS.REPORT_INVENTORY },
  { href: "/admin/delivery-areas", label: "Delivery areas", icon: MapPinned, permission: PERMISSIONS.DELIVERY_AREA_WRITE },
  { href: "/admin/testimonials", label: "Testimonials", icon: MessageSquareQuote, permission: PERMISSIONS.TESTIMONIAL_WRITE },
  { href: "/admin/brands", label: "Brands", icon: Tags, permission: PERMISSIONS.BRAND_WRITE },
] as const;

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const isReady = useAuthStore((s) => s.isReady);
  const user = useAuthStore((s) => s.user);
  const membership = useAuthStore((s) => s.membership);
  const can = useAuthStore((s) => s.can);
  const logout = useLogout();

  useEffect(() => {
    if (!isReady) return;
    if (!user) {
      router.replace(`/admin-login?next=${encodeURIComponent(pathname)}`);
      return;
    }
    // A customer who bookmarks /admin should land somewhere useful rather than
    // on an empty shell full of 403s.
    if (membership && !can(PERMISSIONS.ORDER_READ) && !can(PERMISSIONS.STOCK_READ)) {
      router.replace("/products");
    }
  }, [isReady, user, membership, can, pathname, router]);

  const visible = NAV.filter((item) => can(item.permission));

  if (!isReady || !user) {
    return (
      <div className="grid min-h-dvh place-items-center">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-border border-t-accent" />
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh bg-surface-sunken">
      {/* Mobile scrim */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden
        />
      )}

      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-border bg-surface transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] lg:static lg:translate-x-0",
          sidebarOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-16 items-center justify-between border-b border-border px-5">
          <Link href="/admin" className="flex items-center gap-2.5">
            <span className="grid size-8 place-items-center rounded-[--radius-sm] bg-accent text-accent-foreground">
              <svg viewBox="0 0 24 24" className="size-4" fill="none" aria-hidden>
                <path d="M4 7h16M4 12h10M4 17h16" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" />
              </svg>
            </span>
            <span className="font-display text-base font-semibold tracking-tight">
              Hardware<span className="text-accent">OS</span>
            </span>
          </Link>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="grid size-8 place-items-center rounded-[--radius-sm] hover:bg-muted lg:hidden"
            aria-label="Close navigation"
          >
            <X className="size-4" />
          </button>
        </div>

        <nav aria-label="Admin sections" className="flex-1 space-y-0.5 overflow-y-auto p-3">
          {visible.map((item) => {
            // Exact match for the dashboard, prefix for the rest — otherwise
            // /admin stays highlighted on every child route.
            const active =
              item.href === "/admin" ? pathname === "/admin" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setSidebarOpen(false)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-[--radius-sm] px-3 py-2.5 text-sm transition-colors",
                  active
                    ? "bg-accent-subtle font-medium text-accent"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <item.icon className="size-4 shrink-0" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-border p-3">
          <div className="flex items-center gap-3 rounded-[--radius-sm] px-3 py-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-subtle text-2xs font-semibold text-accent">
              {user.firstName[0]}
              {user.lastName?.[0] ?? ""}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium">
                {user.firstName} {user.lastName}
              </p>
              <p className="truncate text-2xs text-muted-foreground">
                {membership?.role.replace(/_/g, " ").toLowerCase()}
              </p>
            </div>
            <button
              type="button"
              onClick={() => logout.mutate()}
              aria-label="Sign out"
              className="grid size-8 shrink-0 place-items-center rounded-[--radius-sm] text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <LogOut className="size-3.5" />
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-surface/85 px-5 backdrop-blur-xl">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="grid size-9 place-items-center rounded-[--radius-sm] border border-border lg:hidden"
            aria-label="Open navigation"
          >
            <Menu className="size-4" />
          </button>
          <span className="font-display text-sm font-semibold">
            {visible.find((n) =>
              n.href === "/admin" ? pathname === "/admin" : pathname.startsWith(n.href),
            )?.label ?? "Admin"}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <Link
              href="/products"
              className="hidden items-center gap-2 rounded-[--radius-sm] border border-border px-3 py-1.5 text-xs transition-colors hover:bg-muted sm:flex"
            >
              <Package className="size-3.5" />
              View storefront
            </Link>
            <ThemeToggle />
          </div>
        </header>

        <main id="main" className="min-w-0 flex-1 p-5">
          {children}
        </main>
      </div>
    </div>
  );
}
