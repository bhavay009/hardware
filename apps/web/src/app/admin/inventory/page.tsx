"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2, Search } from "lucide-react";
import { Badge, Button } from "@/components/ui";
import { DataTable, TableEmpty, TableSkeleton, Td, Th } from "@/components/admin/table";
import { useAdjustStock, useInventory, useWarehouses } from "@/hooks/admin";
import { userMessage } from "@/lib/api-error";
import { formatPaise } from "@/lib/utils";
import type { InventoryRow } from "@/lib/admin-types";

const REASONS = [
  { value: "CYCLE_COUNT_CORRECTION", label: "Cycle count correction" },
  { value: "DAMAGE", label: "Damage" },
  { value: "THEFT", label: "Theft" },
  { value: "EXPIRY", label: "Expiry" },
  { value: "SAMPLE", label: "Sample" },
  { value: "INTERNAL_USE", label: "Internal use" },
  { value: "OTHER", label: "Other" },
] as const;

export default function InventoryPage() {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-[--radius-lg] bg-muted" />}>
      <InventoryView />
    </Suspense>
  );
}

function InventoryView() {
  const params = useSearchParams();
  const [search, setSearch] = useState("");
  const [lowOnly, setLowOnly] = useState(params.get("low") === "true");
  const [adjusting, setAdjusting] = useState<InventoryRow | null>(null);

  const { data, isLoading, error } = useInventory({ search: search || undefined, lowOnly });

  const totalValue = (data?.data ?? []).reduce((a, r) => a + r.stockValue, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-semibold">Inventory</h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Available = quantity − reserved. Adjustments write to the stock ledger and are audited.
          </p>
        </div>
        <div className="text-right">
          <p className="text-2xs uppercase tracking-wider text-muted-foreground">Stock value on page</p>
          <p className="font-sans text-lg font-semibold">{formatPaise(totalValue)}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-56 flex-1">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search SKU or product…"
            aria-label="Search inventory"
            className="h-9 w-full rounded-[--radius-sm] border border-border bg-surface pl-9 pr-3 text-sm focus:border-accent focus:outline-none"
          />
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={lowOnly}
            onChange={(e) => setLowOnly(e.target.checked)}
            className="size-4 accent-[--accent]"
          />
          Low stock only
        </label>
      </div>

      <DataTable>
        <thead>
          <tr>
            <Th>SKU</Th>
            <Th>Product</Th>
            <Th>Category</Th>
            <Th numeric>On hand</Th>
            <Th numeric>Reserved</Th>
            <Th numeric>Available</Th>
            <Th numeric>Value</Th>
            <Th />
          </tr>
        </thead>
        <tbody>
          {isLoading ? (
            <TableSkeleton cols={8} />
          ) : error ? (
            <TableEmpty colSpan={8} message={userMessage(error)} />
          ) : !data || data.data.length === 0 ? (
            <TableEmpty colSpan={8} message="No stock rows match." />
          ) : (
            data.data.map((r) => (
              <tr key={r.variantId} className="transition-colors hover:bg-muted/40">
                <Td mono>{r.sku}</Td>
                <Td>
                  {r.productName}
                  <span className="ml-2 text-2xs text-muted-foreground">{r.variantName}</span>
                </Td>
                <Td className="text-muted-foreground">{r.category}</Td>
                <Td numeric>{r.quantity}</Td>
                <Td numeric className="text-muted-foreground">{r.reserved}</Td>
                <Td numeric>
                  <span className={r.isLow ? "font-medium text-[--color-warning]" : ""}>
                    {r.available}
                  </span>
                  {r.isLow && (
                    <Badge variant="default" size="sm" className="ml-2">low</Badge>
                  )}
                </Td>
                <Td numeric>{formatPaise(r.stockValue)}</Td>
                <Td className="text-right">
                  <Button size="sm" variant="ghost" onClick={() => setAdjusting(r)}>
                    Adjust
                  </Button>
                </Td>
              </tr>
            ))
          )}
        </tbody>
      </DataTable>

      {adjusting && <AdjustDialog row={adjusting} onClose={() => setAdjusting(null)} />}
    </div>
  );
}

/**
 * Stock adjustment.
 *
 * The input is a signed *difference*, not a new absolute quantity — "add 5" and
 * "set to 5" are different intents and a single ambiguous field is how a cycle
 * count wipes a godown.
 */
function AdjustDialog({ row, onClose }: { row: InventoryRow; onClose: () => void }) {
  const { data: warehouses } = useWarehouses();
  const adjust = useAdjustStock();
  const [warehouseId, setWarehouseId] = useState(row.warehouses[0]?.id ?? "");
  const [difference, setDifference] = useState("");
  const [reason, setReason] = useState<string>("CYCLE_COUNT_CORRECTION");
  const [notes, setNotes] = useState("");

  const diff = Number(difference);
  const valid = warehouseId && Number.isFinite(diff) && diff !== 0;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-5">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Adjust stock for ${row.sku}`}
        className="relative w-full max-w-md rounded-[--radius-lg] border border-border bg-surface p-6 shadow-[var(--shadow-lifted)]"
      >
        <h2 className="font-display text-base font-semibold">Adjust stock</h2>
        <p className="mt-1 font-mono text-2xs text-muted-foreground">
          {row.sku} · {row.productName}
        </p>
        <p className="mt-3 text-sm text-muted-foreground">
          On hand <span className="font-medium text-foreground">{row.quantity}</span>{" "}
          {row.unit.toLowerCase()} · available{" "}
          <span className="font-medium text-foreground">{row.available}</span>
        </p>

        <div className="mt-5 space-y-3">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium">Warehouse</span>
            <select
              value={warehouseId}
              onChange={(e) => setWarehouseId(e.target.value)}
              className="h-9 w-full rounded-[--radius-sm] border border-border bg-surface px-3 text-sm"
            >
              <option value="">Select…</option>
              {(warehouses?.data ?? []).map((w) => (
                <option key={w.id} value={w.id}>{w.name} ({w.code})</option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-medium">
              Difference — positive adds, negative removes
            </span>
            <input
              type="number"
              inputMode="decimal"
              value={difference}
              onChange={(e) => setDifference(e.target.value)}
              placeholder="e.g. -3"
              className="h-9 w-full rounded-[--radius-sm] border border-border bg-surface px-3 text-sm tabular-nums"
            />
            {valid && (
              <span className="mt-1 block text-2xs text-muted-foreground">
                New on-hand will be {Number(row.quantity) + diff} {row.unit.toLowerCase()}
              </span>
            )}
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-medium">Reason</span>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="h-9 w-full rounded-[--radius-sm] border border-border bg-surface px-3 text-sm"
            >
              {REASONS.map((r) => (
                <option key={r.value} value={r.value}>{r.label}</option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-medium">Notes</span>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Counted during Friday stock take"
              className="h-9 w-full rounded-[--radius-sm] border border-border bg-surface px-3 text-sm"
            />
          </label>
        </div>

        {adjust.error && (
          <p role="alert" className="mt-3 text-xs text-[--color-danger]">{userMessage(adjust.error)}</p>
        )}

        <div className="mt-5 flex gap-2">
          <Button
            disabled={!valid || adjust.isPending}
            onClick={() =>
              adjust.mutate(
                {
                  warehouseId,
                  reason,
                  notes: notes || undefined,
                  lines: [{ variantId: row.variantId, difference: diff }],
                },
                { onSuccess: onClose },
              )
            }
          >
            {adjust.isPending && <Loader2 className="animate-spin" />}
            Save adjustment
          </Button>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
        </div>
      </div>
    </div>
  );
}
