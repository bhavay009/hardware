"use client";

import { useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { Badge, Button } from "@/components/ui";
import { DataTable, TableEmpty, TableSkeleton, Td, Th } from "@/components/admin/table";
import { usePurchaseOrders, useSuppliers, useTransitionPurchaseOrder } from "@/hooks/admin";
import { userMessage } from "@/lib/api-error";
import { formatPaise } from "@/lib/utils";

/**
 * Purchasing.
 *
 * As with orders, the action column offers only the next legal PO transition —
 * the same table the service enforces, so the UI can never suggest a move the
 * API will reject.
 */
const NEXT_PO: Record<string, { status: string; label: string } | undefined> = {
  DRAFT: { status: "PENDING_APPROVAL", label: "Submit" },
  PENDING_APPROVAL: { status: "APPROVED", label: "Approve" },
  APPROVED: { status: "SENT_TO_SUPPLIER", label: "Send to supplier" },
};

const TONE: Record<string, "default" | "accent" | "success" | "outline"> = {
  DRAFT: "outline",
  PENDING_APPROVAL: "accent",
  APPROVED: "accent",
  SENT_TO_SUPPLIER: "accent",
  PARTIALLY_RECEIVED: "accent",
  RECEIVED: "success",
  CLOSED: "default",
  CANCELLED: "default",
};

export default function PurchaseOrdersPage() {
  const [tab, setTab] = useState<"orders" | "suppliers">("orders");
  const { data, isLoading, error } = usePurchaseOrders();
  const suppliers = useSuppliers();
  const transition = useTransitionPurchaseOrder();

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-xl font-semibold">Purchasing</h1>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Goods receipt moves stock in through the ledger — short supply is recorded, not rejected.
        </p>
      </div>

      <div className="flex gap-2" role="tablist">
        {(["orders", "suppliers"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={
              tab === t
                ? "rounded-full border border-accent bg-accent-subtle px-4 py-1.5 text-xs font-medium capitalize text-accent"
                : "rounded-full border border-border px-4 py-1.5 text-xs capitalize text-muted-foreground transition-colors hover:bg-muted"
            }
          >
            {t === "orders" ? "Purchase orders" : "Suppliers"}
          </button>
        ))}
      </div>

      {transition.error && (
        <p role="alert" className="rounded-[--radius-sm] border border-border px-3 py-2 text-xs text-[--color-danger]">
          {userMessage(transition.error)}
        </p>
      )}

      {tab === "orders" ? (
        <DataTable>
          <thead>
            <tr>
              <Th>PO number</Th>
              <Th>Supplier</Th>
              <Th>Warehouse</Th>
              <Th numeric>Lines</Th>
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
              <TableEmpty
                colSpan={7}
                message="No purchase orders yet. Create one to start tracking inbound stock."
              />
            ) : (
              data.data.map((po) => {
                const next = NEXT_PO[po.status];
                const busy = transition.isPending && transition.variables?.id === po.id;
                return (
                  <tr key={po.id} className="transition-colors hover:bg-muted/40">
                    <Td mono>{po.poNumber}</Td>
                    <Td>
                      {po.supplier.name}
                      <span className="ml-2 font-mono text-2xs text-muted-foreground">
                        {po.supplier.code}
                      </span>
                    </Td>
                    <Td className="text-muted-foreground">{po.warehouse.name}</Td>
                    <Td numeric>{po._count.items}</Td>
                    <Td numeric className="font-medium">{formatPaise(po.totalAmount)}</Td>
                    <Td>
                      <Badge variant={TONE[po.status] ?? "default"} size="sm">
                        {po.status.replace(/_/g, " ")}
                      </Badge>
                    </Td>
                    <Td className="text-right">
                      {next && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => transition.mutate({ id: po.id, status: next.status })}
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
      ) : (
        <DataTable>
          <thead>
            <tr>
              <Th>Code</Th>
              <Th>Supplier</Th>
              <Th>Phone</Th>
              <Th>GSTIN</Th>
              <Th numeric>Credit days</Th>
              <Th numeric>Outstanding</Th>
              <Th numeric>POs</Th>
            </tr>
          </thead>
          <tbody>
            {suppliers.isLoading ? (
              <TableSkeleton cols={7} />
            ) : !suppliers.data || suppliers.data.data.length === 0 ? (
              <TableEmpty colSpan={7} message="No suppliers yet." />
            ) : (
              suppliers.data.data.map((s) => (
                <tr key={s.id} className="transition-colors hover:bg-muted/40">
                  <Td mono>{s.code}</Td>
                  <Td>
                    {s.name}
                    {s.companyName && (
                      <span className="ml-2 text-2xs text-muted-foreground">{s.companyName}</span>
                    )}
                  </Td>
                  <Td mono>{s.phone}</Td>
                  <Td mono className="text-muted-foreground">{s.gstin ?? "—"}</Td>
                  <Td numeric>{s.creditDays}</Td>
                  <Td numeric>{formatPaise(s.outstandingAmount)}</Td>
                  <Td numeric>{s._count.purchaseOrders}</Td>
                </tr>
              ))
            )}
          </tbody>
        </DataTable>
      )}
    </div>
  );
}
