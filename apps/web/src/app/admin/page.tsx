"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { RankedBars, RevenueChart, StatTile, StatusBreakdown } from "@/components/admin/charts";
import { DataTable, Td, Th } from "@/components/admin/table";
import { useDashboard } from "@/hooks/admin";
import { userMessage } from "@/lib/api-error";
import { formatPaise } from "@/lib/utils";

const RANGES = [
  { label: "7 days", value: 7 },
  { label: "30 days", value: 30 },
  { label: "90 days", value: 90 },
] as const;

export default function AdminDashboard() {
  const [days, setDays] = useState<number>(30);
  const { data, isLoading, isFetching, error } = useDashboard(days);

  if (error) {
    return (
      <div className="rounded-[--radius-lg] border border-border bg-surface p-10 text-center">
        <p className="text-sm text-muted-foreground">{userMessage(error)}</p>
      </div>
    );
  }

  const s = data?.summary;
  // Delta is today vs yesterday, not today vs the period average — a shop owner
  // asks "how is today going?", and comparing a partial day to a 30-day mean
  // would report a collapse every morning.
  const revenueDelta =
    s && s.previous.revenue > 0
      ? ((s.today.revenue - s.previous.revenue) / s.previous.revenue) * 100
      : null;
  const ordersDelta =
    s && s.previous.orders > 0
      ? ((s.today.orders - s.previous.orders) / s.previous.orders) * 100
      : null;

  return (
    <div className="space-y-6">
      {/* Filters live in one row above the charts — never inside a chart card. */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-semibold">Dashboard</h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Revenue counts confirmed orders onward — cancelled orders are excluded.
          </p>
        </div>
        <div className="flex rounded-[--radius-sm] border border-border p-0.5" role="group" aria-label="Date range">
          {RANGES.map((r) => (
            <button
              key={r.value}
              type="button"
              onClick={() => setDays(r.value)}
              aria-pressed={days === r.value}
              className={
                days === r.value
                  ? "rounded-[--radius-xs] bg-accent px-3 py-1.5 text-xs font-medium text-accent-foreground"
                  : "rounded-[--radius-xs] px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
              }
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* Dim on refetch rather than showing skeletons — a skeleton flash on
          every range change reads as the page breaking. */}
      <div className={isFetching && !isLoading ? "opacity-60 transition-opacity" : ""}>
        {isLoading || !data || !s ? (
          <StatSkeleton />
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatTile
                label="Today's revenue"
                value={formatPaise(s.today.revenue)}
                delta={revenueDelta !== null ? { value: revenueDelta, label: "vs yesterday" } : null}
                hint="vs yesterday"
              />
              <StatTile
                label="Today's orders"
                value={String(s.today.orders)}
                delta={ordersDelta !== null ? { value: ordersDelta, label: "vs yesterday" } : null}
                hint="vs yesterday"
              />
              <StatTile
                label={`Gross profit · ${days}d`}
                value={formatPaise(s.period.grossProfit)}
                hint="per-batch cost, dispatched lines only"
              />
              <StatTile
                label="Outstanding receivables"
                value={formatPaise(s.outstandingAmount)}
                hint={`${s.counts.outstandingCustomers} customers on credit`}
                tone={s.outstandingAmount > 0 ? "warning" : "neutral"}
              />
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <MiniStat label={`Revenue · ${days}d`} value={formatPaise(s.period.revenue)} />
              <MiniStat label={`Orders · ${days}d`} value={String(s.period.orders)} />
              <MiniStat label="Active products" value={String(s.counts.products)} />
              <MiniStat
                label="Pending orders"
                value={String(s.counts.pendingOrders)}
                href="/admin/orders?status=PENDING"
              />
            </div>

            <div className="mt-6 grid gap-4 xl:grid-cols-3">
              <div className="xl:col-span-2">
                <RevenueChart data={data.revenueSeries} />
              </div>
              <StatusBreakdown data={data.ordersByStatus} />
            </div>

            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <RankedBars
                title="Sales by category"
                subtitle={`Revenue share, last ${days} days`}
                data={data.salesByCategory.map((c) => ({
                  label: c.name,
                  value: c.revenue,
                  display: formatPaise(c.revenue),
                }))}
              />
              <RankedBars
                title="Top products"
                subtitle={`By revenue, last ${days} days`}
                data={data.topProducts.map((p) => ({
                  label: p.name,
                  sublabel: p.sku,
                  value: p.revenue,
                  display: formatPaise(p.revenue),
                }))}
              />
            </div>

            <section className="mt-4">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-display text-sm font-semibold">
                  <AlertTriangle
                    className={
                      data.lowStock.length > 0
                        ? "size-4 text-[--color-warning]"
                        : "size-4 text-muted-foreground"
                    }
                  />
                  Low stock
                  {data.lowStock.length > 0 && (
                    <span className="rounded-full bg-[color-mix(in_oklch,var(--color-warning)_18%,transparent)] px-2 py-0.5 text-2xs font-medium text-[--color-warning]">
                      {data.lowStock.length}
                    </span>
                  )}
                </h2>
                <Link
                  href="/admin/inventory?low=true"
                  className="inline-flex items-center gap-1 text-xs text-accent hover:underline"
                >
                  Manage inventory
                  <ArrowRight className="size-3" />
                </Link>
              </div>

              <DataTable>
                <thead>
                  <tr>
                    <Th>SKU</Th>
                    <Th>Product</Th>
                    <Th numeric>Available</Th>
                    <Th numeric>Threshold</Th>
                    <Th numeric>Restock cost</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.lowStock.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-10 text-center text-sm text-muted-foreground">
                        Nothing below its reorder threshold.
                      </td>
                    </tr>
                  ) : (
                    data.lowStock.map((r) => (
                      <tr key={r.variantId}>
                        <Td mono>{r.sku}</Td>
                        <Td>
                          {r.productName}
                          <span className="ml-2 text-2xs text-muted-foreground">{r.variantName}</span>
                        </Td>
                        <Td numeric>
                          <span className="font-medium text-[--color-warning]">
                            {r.available} {r.unit.toLowerCase()}
                          </span>
                        </Td>
                        <Td numeric>{r.threshold}</Td>
                        <Td numeric>{formatPaise(r.reorderValue)}</Td>
                      </tr>
                    ))
                  )}
                </tbody>
              </DataTable>
            </section>
          </>
        )}
      </div>
    </div>
  );
}

function MiniStat({ label, value, href }: { label: string; value: string; href?: string }) {
  const body = (
    <div className="rounded-[--radius-md] border border-border bg-surface px-4 py-3">
      <p className="text-2xs uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-1 font-sans text-lg font-semibold">{value}</p>
    </div>
  );
  return href ? (
    <Link href={href} className="transition-colors hover:opacity-80">
      {body}
    </Link>
  ) : (
    body
  );
}

function StatSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="rounded-[--radius-lg] border border-border bg-surface p-5">
          <div className="h-3 w-24 animate-pulse rounded bg-muted" />
          <div className="mt-3 h-8 w-32 animate-pulse rounded bg-muted" />
        </div>
      ))}
    </div>
  );
}
