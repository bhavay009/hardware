"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui";
import { DataTable, TableEmpty, TableSkeleton, Td, Th } from "@/components/admin/table";
import { useGstReport, useInventoryReport, useReceivablesReport } from "@/hooks/admin";
import { userMessage } from "@/lib/api-error";
import { formatPaise } from "@/lib/utils";

type Tab = "gst" | "inventory" | "receivables";

const TABS: Array<{ value: Tab; label: string; hint: string }> = [
  { value: "gst", label: "GST", hint: "HSN-wise outward supply — the shape GSTR-1 needs" },
  { value: "inventory", label: "Inventory valuation", hint: "Stock on hand at moving-average cost" },
  { value: "receivables", label: "Receivables ageing", hint: "Overdue buckets from the credit ledger" },
];

export default function ReportsPage() {
  const [tab, setTab] = useState<Tab>("gst");
  const [from, setFrom] = useState(firstOfFinancialYear());
  const [to, setTo] = useState(todayIso());

  const active = TABS.find((t) => t.value === tab)!;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-xl font-semibold">Reports</h1>
        <p className="mt-0.5 text-xs text-muted-foreground">{active.hint}</p>
      </div>

      {/* One filter row above the content — never per-card filters. */}
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex gap-2" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.value}
              role="tab"
              aria-selected={tab === t.value}
              onClick={() => setTab(t.value)}
              className={
                tab === t.value
                  ? "rounded-full border border-accent bg-accent-subtle px-4 py-1.5 text-xs font-medium text-accent"
                  : "rounded-full border border-border px-4 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted"
              }
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === "gst" && (
          <div className="ml-auto flex items-end gap-2">
            <label className="text-xs">
              <span className="mb-1 block text-muted-foreground">From</span>
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="h-9 rounded-[--radius-sm] border border-border bg-surface px-3 text-sm"
              />
            </label>
            <label className="text-xs">
              <span className="mb-1 block text-muted-foreground">To</span>
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="h-9 rounded-[--radius-sm] border border-border bg-surface px-3 text-sm"
              />
            </label>
          </div>
        )}
      </div>

      {tab === "gst" && <GstTable from={from} to={to} />}
      {tab === "inventory" && <InventoryTable />}
      {tab === "receivables" && <ReceivablesTable />}
    </div>
  );
}

function GstTable({ from, to }: { from: string; to: string }) {
  const { data, isLoading, error } = useGstReport(from, to);

  return (
    <>
      {data && (
        <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-5">
          <Summary label="Taxable value" value={formatPaise(data.totals.taxableValue)} />
          <Summary label="CGST" value={formatPaise(data.totals.cgst)} />
          <Summary label="SGST" value={formatPaise(data.totals.sgst)} />
          <Summary label="IGST" value={formatPaise(data.totals.igst)} />
          <Summary label="Invoice total" value={formatPaise(data.totals.total)} emphasis />
        </div>
      )}

      <DataTable className="mt-4">
        <thead>
          <tr>
            <Th>HSN</Th>
            <Th numeric>Rate</Th>
            <Th numeric>Taxable value</Th>
            <Th numeric>CGST</Th>
            <Th numeric>SGST</Th>
            <Th numeric>IGST</Th>
            <Th numeric>Total</Th>
          </tr>
        </thead>
        <tbody>
          {isLoading ? (
            <TableSkeleton cols={7} />
          ) : error ? (
            <TableEmpty colSpan={7} message={userMessage(error)} />
          ) : !data || data.rows.length === 0 ? (
            <TableEmpty colSpan={7} message="No outward supplies in this period." />
          ) : (
            data.rows.map((r, i) => (
              <tr key={`${r.hsnCode}-${r.taxPercent}-${i}`}>
                <Td mono>{r.hsnCode ?? "—"}</Td>
                <Td numeric>{Number(r.taxPercent)}%</Td>
                <Td numeric>{formatPaise(r.taxableValue)}</Td>
                <Td numeric>{formatPaise(r.cgst)}</Td>
                <Td numeric>{formatPaise(r.sgst)}</Td>
                <Td numeric>{formatPaise(r.igst)}</Td>
                <Td numeric className="font-medium">{formatPaise(r.total)}</Td>
              </tr>
            ))
          )}
        </tbody>
      </DataTable>

      {data && data.rows.length > 0 && (
        <ExportButton
          filename={`gst-${from}-to-${to}.csv`}
          headers={["HSN", "Rate %", "Taxable", "CGST", "SGST", "IGST", "Total"]}
          rows={data.rows.map((r) => [
            r.hsnCode ?? "",
            r.taxPercent,
            paiseToRupeeString(r.taxableValue),
            paiseToRupeeString(r.cgst),
            paiseToRupeeString(r.sgst),
            paiseToRupeeString(r.igst),
            paiseToRupeeString(r.total),
          ])}
        />
      )}
    </>
  );
}

function InventoryTable() {
  const { data, isLoading, error } = useInventoryReport();

  return (
    <>
      {data && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Summary label="Total stock value" value={formatPaise(data.totals.stockValue)} emphasis />
          <Summary label="SKUs in stock" value={String(data.totals.skus)} />
        </div>
      )}

      <DataTable className="mt-4">
        <thead>
          <tr>
            <Th>SKU</Th>
            <Th>Product</Th>
            <Th numeric>On hand</Th>
            <Th numeric>Reserved</Th>
            <Th numeric>Unit cost</Th>
            <Th numeric>Stock value</Th>
          </tr>
        </thead>
        <tbody>
          {isLoading ? (
            <TableSkeleton cols={6} />
          ) : error ? (
            <TableEmpty colSpan={6} message={userMessage(error)} />
          ) : !data || data.rows.length === 0 ? (
            <TableEmpty colSpan={6} message="No stock on hand." />
          ) : (
            data.rows.map((r) => (
              <tr key={r.variantId}>
                <Td mono>{r.sku}</Td>
                <Td>{r.productName}</Td>
                <Td numeric>{r.quantity} {r.unit.toLowerCase()}</Td>
                <Td numeric className="text-muted-foreground">{r.reserved}</Td>
                <Td numeric>{formatPaise(r.costPrice)}</Td>
                <Td numeric className="font-medium">{formatPaise(r.stockValue)}</Td>
              </tr>
            ))
          )}
        </tbody>
      </DataTable>
    </>
  );
}

function ReceivablesTable() {
  const { data, isLoading, error } = useReceivablesReport();

  return (
    <>
      {data && (
        <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-5">
          <Summary label="Total outstanding" value={formatPaise(data.totals.outstanding)} emphasis />
          <Summary label="Not yet due" value={formatPaise(data.totals.current)} />
          <Summary label="1–30 days" value={formatPaise(data.totals.days30)} />
          <Summary label="31–60 days" value={formatPaise(data.totals.days60)} />
          <Summary label="60+ days" value={formatPaise(data.totals.days90plus)} tone="danger" />
        </div>
      )}

      <DataTable className="mt-4">
        <thead>
          <tr>
            <Th>Code</Th>
            <Th>Customer</Th>
            <Th numeric>Outstanding</Th>
            <Th numeric>Not due</Th>
            <Th numeric>1–30</Th>
            <Th numeric>31–60</Th>
            <Th numeric>60+</Th>
          </tr>
        </thead>
        <tbody>
          {isLoading ? (
            <TableSkeleton cols={7} />
          ) : error ? (
            <TableEmpty colSpan={7} message={userMessage(error)} />
          ) : !data || data.rows.length === 0 ? (
            <TableEmpty colSpan={7} message="Nothing outstanding — every customer is settled." />
          ) : (
            data.rows.map((r) => (
              <tr key={r.customerProfileId}>
                <Td mono>{r.code}</Td>
                <Td>{r.name}</Td>
                <Td numeric className="font-medium">{formatPaise(r.outstanding)}</Td>
                <Td numeric className="text-muted-foreground">{formatPaise(r.current)}</Td>
                <Td numeric>{formatPaise(r.days30)}</Td>
                <Td numeric>{formatPaise(r.days60)}</Td>
                <Td numeric className={r.days90plus > 0 ? "font-medium text-[--color-danger]" : ""}>
                  {formatPaise(r.days90plus)}
                </Td>
              </tr>
            ))
          )}
        </tbody>
      </DataTable>
    </>
  );
}

function Summary({
  label,
  value,
  emphasis,
  tone,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
  tone?: "danger";
}) {
  return (
    <div className="rounded-[--radius-md] border border-border bg-surface px-4 py-3">
      <p className="text-2xs uppercase tracking-wider text-muted-foreground">{label}</p>
      <p
        className={
          tone === "danger"
            ? "mt-1 font-sans text-lg font-semibold text-[--color-danger]"
            : emphasis
              ? "mt-1 font-sans text-lg font-semibold text-accent"
              : "mt-1 font-sans text-lg font-semibold"
        }
      >
        {value}
      </p>
    </div>
  );
}

/**
 * CSV export. Generated client-side from data already in the cache — no extra
 * round trip, and the accountant gets the file their software actually accepts.
 */
function ExportButton({
  filename,
  headers,
  rows,
}: {
  filename: string;
  headers: string[];
  rows: string[][];
}) {
  function download() {
    const csv = [headers, ...rows]
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <Button variant="outline" size="sm" className="mt-4" onClick={download}>
      <Download />
      Export CSV
    </Button>
  );
}

/** Rupees with two decimals — accounting software expects a decimal, not paise. */
function paiseToRupeeString(paise: number): string {
  return (paise / 100).toFixed(2);
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Indian financial year starts 1 April. */
function firstOfFinancialYear(): string {
  const now = new Date();
  const year = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return `${year}-04-01`;
}
