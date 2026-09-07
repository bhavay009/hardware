"use client";

import { Badge } from "@/components/ui";
import { DataTable, TableEmpty, TableSkeleton, Td, Th } from "@/components/admin/table";
import { useAdminCustomers } from "@/hooks/admin";
import { userMessage } from "@/lib/api-error";
import { formatPaise } from "@/lib/utils";

/**
 * Customer book, sorted by outstanding balance — the list a shop owner actually
 * wants is "who owes me money", not "who signed up most recently".
 */
export default function CustomersPage() {
  const { data, isLoading, error } = useAdminCustomers();

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-xl font-semibold">Customers</h1>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Sorted by outstanding balance. Credit usage is against each customer&apos;s own limit.
        </p>
      </div>

      <DataTable>
        <thead>
          <tr>
            <Th>Code</Th>
            <Th>Customer</Th>
            <Th>Type</Th>
            <Th numeric>Orders</Th>
            <Th numeric>Lifetime value</Th>
            <Th numeric>Credit limit</Th>
            <Th numeric>Outstanding</Th>
            <Th>Credit used</Th>
          </tr>
        </thead>
        <tbody>
          {isLoading ? (
            <TableSkeleton cols={8} />
          ) : error ? (
            <TableEmpty colSpan={8} message={userMessage(error)} />
          ) : !data || data.data.length === 0 ? (
            <TableEmpty colSpan={8} message="No customers yet." />
          ) : (
            data.data.map((c) => (
              <tr key={c.id} className="transition-colors hover:bg-muted/40">
                <Td mono>{c.code}</Td>
                <Td>
                  {c.name}
                  {c.companyName && (
                    <span className="ml-2 text-2xs text-muted-foreground">{c.companyName}</span>
                  )}
                  {c.isCreditBlocked && (
                    <Badge variant="default" size="sm" className="ml-2">blocked</Badge>
                  )}
                </Td>
                <Td className="capitalize text-muted-foreground">
                  {c.customerType.replace(/_/g, " ").toLowerCase()}
                </Td>
                <Td numeric>{c.totalOrders}</Td>
                <Td numeric>{formatPaise(c.lifetimeValue)}</Td>
                <Td numeric className="text-muted-foreground">{formatPaise(c.creditLimit)}</Td>
                <Td numeric className="font-medium">{formatPaise(c.outstandingAmount)}</Td>
                <Td>
                  {c.creditUsedPercent === null ? (
                    <span className="text-2xs text-muted-foreground">No credit</span>
                  ) : (
                    <span className="flex items-center gap-2">
                      {/* Meter: the fill carries severity, the track stays neutral. */}
                      <span className="h-1.5 w-16 overflow-hidden rounded-full bg-muted">
                        <span
                          className="block h-full rounded-r-[4px]"
                          style={{
                            width: `${Math.min(c.creditUsedPercent, 100)}%`,
                            backgroundColor:
                              c.creditUsedPercent >= 90
                                ? "var(--color-danger)"
                                : c.creditUsedPercent >= 70
                                  ? "var(--color-warning)"
                                  : "var(--accent)",
                          }}
                        />
                      </span>
                      <span className="text-2xs tabular-nums text-muted-foreground">
                        {c.creditUsedPercent}%
                      </span>
                    </span>
                  )}
                </Td>
              </tr>
            ))
          )}
        </tbody>
      </DataTable>
    </div>
  );
}
