"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Badge, Button } from "@/components/ui";
import { DataTable, TableEmpty, TableSkeleton, Td, Th } from "@/components/admin/table";
import { useOrders } from "@/hooks";
import { useTransitionOrder } from "@/hooks/admin";
import { STATUS_TONE } from "@/lib/order-status";
import { userMessage } from "@/lib/api-error";
import { formatPaise } from "@/lib/utils";
import type { OrderStatus } from "@/lib/types";

/**
 * Order queue — the screen a sales manager lives in.
 *
 * The action column offers only the *next legal transition*, taken from the same
 * state machine the API enforces. Showing every button and letting the server
 * reject most of them trains people to ignore errors.
 */
const NEXT_ACTION: Partial<Record<OrderStatus, { action: "confirm" | "pack" | "dispatch"; label: string }>> = {
  PENDING: { action: "confirm", label: "Confirm" },
  CONFIRMED: { action: "pack", label: "Mark packed" },
  PACKED: { action: "dispatch", label: "Dispatch" },
};

const FILTERS: Array<{ label: string; value?: OrderStatus }> = [
  { label: "All" },
  { label: "Pending", value: "PENDING" },
  { label: "Confirmed", value: "CONFIRMED" },
  { label: "Packed", value: "PACKED" },
  { label: "Dispatched", value: "DISPATCHED" },
  { label: "Delivered", value: "DELIVERED" },
];

export default function AdminOrdersPage() {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-[--radius-lg] bg-muted" />}>
      <OrdersView />
    </Suspense>
  );
}

function OrdersView() {
  const params = useSearchParams();
  const [status, setStatus] = useState<OrderStatus | undefined>(
    (params.get("status") as OrderStatus | null) ?? undefined,
  );
  const { data, isLoading, error } = useOrders(status ? { status } : {});
  const transition = useTransitionOrder();

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-xl font-semibold">Orders</h1>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Dispatching releases the reservation and deducts stock in one transaction.
        </p>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
        {FILTERS.map((f) => (
          <button
            key={f.label}
            type="button"
            onClick={() => setStatus(f.value)}
            aria-pressed={status === f.value}
            className={
              status === f.value
                ? "rounded-full border border-accent bg-accent-subtle px-3.5 py-1.5 text-xs font-medium text-accent"
                : "rounded-full border border-border px-3.5 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            }
          >
            {f.label}
          </button>
        ))}
      </div>

      {transition.error && (
        <p role="alert" className="rounded-[--radius-sm] border border-border px-3 py-2 text-xs text-[--color-danger]">
          {userMessage(transition.error)}
        </p>
      )}

      <DataTable>
        <thead>
          <tr>
            <Th>Order</Th>
            <Th>Date</Th>
            <Th>Payment</Th>
            <Th numeric>Items</Th>
            <Th numeric>Total</Th>
            <Th>Status</Th>
            <Th />
          </tr>
        </thead>
        <tbody>
          {isLoading ? (
            <TableSkeleton cols={7} />
          ) : error ? (
            <TableEmpty colSpan={7} message={userMessage(error)} />
          ) : !data || data.data.length === 0 ? (
            <TableEmpty colSpan={7} message="No orders match this filter." />
          ) : (
            data.data.map((o) => {
              const next = NEXT_ACTION[o.status];
              const busy = transition.isPending && transition.variables?.id === o.id;
              return (
                <tr key={o.id} className="transition-colors hover:bg-muted/40">
                  <Td mono>
                    {/* The customer-facing order page was removed with the
                        login wall; there is no admin order-detail page yet, so
                        this is plain text rather than a link to nowhere. */}
                    {o.orderNumber}
                  </Td>
                  <Td>
                    {new Date(o.createdAt).toLocaleDateString("en-IN", {
                      day: "numeric", month: "short", year: "2-digit",
                    })}
                  </Td>
                  <Td className="capitalize">{o.paymentMethod.replace(/_/g, " ").toLowerCase()}</Td>
                  <Td numeric>{o._count.items}</Td>
                  <Td numeric className="font-medium">{formatPaise(o.totalAmount)}</Td>
                  <Td>
                    <Badge variant={STATUS_TONE[o.status]} size="sm">
                      {o.status.replace(/_/g, " ")}
                    </Badge>
                  </Td>
                  <Td className="text-right">
                    {next && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => transition.mutate({ id: o.id, action: next.action })}
                      >
                        {busy && <Loader2 className="animate-spin" />}
                        {next.label}
                      </Button>
                    )}
                  </Td>
                </tr>
              );
            })
          )}
        </tbody>
      </DataTable>
    </div>
  );
}
