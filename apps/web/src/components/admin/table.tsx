"use client";

import { cn } from "@/lib/utils";

/**
 * Dense data table primitives for the ERP surface.
 *
 * Deliberately denser than the storefront: a shop with 4,000 SKUs does not want
 * an airy table. Numeric columns are right-aligned and `tabular-nums` so digits
 * line up in a column — that is what tabular figures are for, unlike a large
 * standalone stat where they look gappy.
 */

export function DataTable({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className="overflow-x-auto rounded-[--radius-lg] border border-border bg-surface">
      <table className={cn("w-full min-w-[640px] text-sm", className)}>{children}</table>
    </div>
  );
}

export function Th({
  children,
  numeric,
  className,
}: {
  children?: React.ReactNode;
  numeric?: boolean;
  className?: string;
}) {
  return (
    <th
      scope="col"
      className={cn(
        "whitespace-nowrap border-b border-border px-4 py-3 text-left text-2xs font-medium uppercase tracking-wider text-muted-foreground",
        numeric && "text-right",
        className,
      )}
    >
      {children}
    </th>
  );
}

export function Td({
  children,
  numeric,
  mono,
  className,
}: {
  children?: React.ReactNode;
  numeric?: boolean;
  mono?: boolean;
  className?: string;
}) {
  return (
    <td
      className={cn(
        "border-b border-border/60 px-4 py-3",
        numeric && "text-right tabular-nums",
        mono && "font-mono text-xs",
        className,
      )}
    >
      {children}
    </td>
  );
}

export function TableEmpty({ colSpan, message }: { colSpan: number; message: string }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-16 text-center text-sm text-muted-foreground">
        {message}
      </td>
    </tr>
  );
}

export function TableSkeleton({ rows = 6, cols }: { rows?: number; cols: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, r) => (
        <tr key={r}>
          {Array.from({ length: cols }).map((_, c) => (
            <td key={c} className="border-b border-border/60 px-4 py-3">
              <div className="h-3 animate-pulse rounded bg-muted" />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
