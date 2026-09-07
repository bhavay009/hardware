import { OrderStatus, PaymentStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * Dashboard analytics.
 *
 * Every figure here is computed with SQL aggregates rather than by loading rows
 * into Node and reducing. That is not premature optimisation: a shop with two
 * years of history has hundreds of thousands of order lines, and "fetch all
 * orders then sum in JS" is the query that takes the dashboard from 80ms to
 * thirty seconds somewhere around month eighteen.
 *
 * Revenue is always measured on **non-cancelled** orders. Including cancelled
 * ones inflates every number on the page and is the most common reporting bug in
 * a commerce back office.
 */

/** Orders that represent real, recognised revenue. */
const REVENUE_STATUSES: OrderStatus[] = [
  OrderStatus.CONFIRMED,
  OrderStatus.PACKED,
  OrderStatus.DISPATCHED,
  OrderStatus.DELIVERED,
];

export interface DashboardSummary {
  today: { revenue: number; orders: number; averageOrderValue: number };
  /** Same window length, immediately prior — the basis for every delta shown. */
  previous: { revenue: number; orders: number };
  period: { revenue: number; orders: number; grossProfit: number; customers: number };
  counts: { products: number; lowStock: number; pendingOrders: number; outstandingCustomers: number };
  outstandingAmount: number;
}

export async function getDashboardSummary(
  tenantId: string,
  days = 30,
): Promise<DashboardSummary> {
  const now = new Date();
  const todayStart = startOfDay(now);
  const periodStart = new Date(todayStart.getTime() - days * 864e5);
  const prevPeriodStart = new Date(periodStart.getTime() - days * 864e5);
  const yesterdayStart = new Date(todayStart.getTime() - 864e5);

  const [todayAgg, yesterdayAgg, periodAgg, prevAgg, profit, counts, outstanding] =
    await Promise.all([
      revenueBetween(tenantId, todayStart, now),
      revenueBetween(tenantId, yesterdayStart, todayStart),
      revenueBetween(tenantId, periodStart, now),
      revenueBetween(tenantId, prevPeriodStart, periodStart),
      grossProfitBetween(tenantId, periodStart, now),
      dashboardCounts(tenantId),
      outstandingReceivables(tenantId),
    ]);

  return {
    today: {
      revenue: todayAgg.revenue,
      orders: todayAgg.orders,
      averageOrderValue: todayAgg.orders > 0 ? Math.round(todayAgg.revenue / todayAgg.orders) : 0,
    },
    previous: { revenue: yesterdayAgg.revenue, orders: yesterdayAgg.orders },
    period: {
      revenue: periodAgg.revenue,
      orders: periodAgg.orders,
      grossProfit: profit,
      customers: counts.activeCustomers,
    },
    counts: {
      products: counts.products,
      lowStock: counts.lowStock,
      pendingOrders: counts.pendingOrders,
      outstandingCustomers: outstanding.customers,
    },
    outstandingAmount: outstanding.amount,
  };
}

async function revenueBetween(
  tenantId: string,
  from: Date,
  to: Date,
): Promise<{ revenue: number; orders: number }> {
  const agg = await prisma.order.aggregate({
    where: {
      tenantId,
      deletedAt: null,
      status: { in: REVENUE_STATUSES },
      createdAt: { gte: from, lt: to },
    },
    _sum: { totalAmount: true },
    _count: true,
  });
  return { revenue: agg._sum.totalAmount ?? 0, orders: agg._count };
}

/**
 * Gross profit = Σ (unitPrice − costPriceAtSale) × quantity.
 *
 * `costPriceAtSale` is written at dispatch from the batch actually consumed, so
 * this is real per-batch margin rather than an average that hides which cement
 * purchase made money. Lines not yet dispatched have a null cost and are
 * excluded — counting them at zero cost would report 100% margin.
 */
async function grossProfitBetween(tenantId: string, from: Date, to: Date): Promise<number> {
  const rows = await prisma.$queryRaw<Array<{ profit: bigint | null }>>`
    SELECT SUM((oi."unitPrice" - oi."costPriceAtSale") * oi.quantity)::bigint AS profit
    FROM order_items oi
    JOIN orders o ON o.id = oi."orderId"
    WHERE o."tenantId" = ${tenantId}::uuid
      AND o.status = ANY(${REVENUE_STATUSES}::"OrderStatus"[])
      AND o."deletedAt" IS NULL
      AND o."createdAt" >= ${from} AND o."createdAt" < ${to}
      AND oi."costPriceAtSale" IS NOT NULL
  `;
  return Number(rows[0]?.profit ?? 0);
}

async function dashboardCounts(tenantId: string) {
  const [products, lowStock, pendingOrders, activeCustomers] = await Promise.all([
    prisma.product.count({ where: { tenantId, deletedAt: null, status: "ACTIVE" } }),
    countLowStock(tenantId),
    prisma.order.count({
      where: { tenantId, deletedAt: null, status: OrderStatus.PENDING },
    }),
    prisma.customerProfile.count({ where: { tenantId, deletedAt: null } }),
  ]);
  return { products, lowStock, pendingOrders, activeCustomers };
}

/**
 * Low stock is per-variant against that variant's own threshold — a shop keeps
 * 500 bags of cement and 5 impact drills, so a single global number would either
 * scream about the drills or stay silent about the cement.
 */
async function countLowStock(tenantId: string): Promise<number> {
  const rows = await prisma.$queryRaw<Array<{ count: bigint }>>`
    SELECT COUNT(*)::bigint AS count
    FROM (
      SELECT si."variantId"
      FROM stock_items si
      JOIN product_variants pv ON pv.id = si."variantId"
      WHERE si."tenantId" = ${tenantId}::uuid
        AND pv."deletedAt" IS NULL
        AND pv."isActive" = true
      GROUP BY si."variantId", pv."lowStockThreshold"
      HAVING SUM(si.quantity - si.reserved) <= pv."lowStockThreshold"
    ) low
  `;
  return Number(rows[0]?.count ?? 0);
}

async function outstandingReceivables(tenantId: string) {
  const agg = await prisma.customerProfile.aggregate({
    where: { tenantId, deletedAt: null, outstandingAmount: { gt: 0 } },
    _sum: { outstandingAmount: true },
    _count: true,
  });
  return { amount: agg._sum.outstandingAmount ?? 0, customers: agg._count };
}

/* ── Time series ────────────────────────────────────────────────────────── */

export interface RevenuePoint {
  date: string;
  revenue: number;
  orders: number;
}

/**
 * Daily revenue, gap-filled.
 *
 * `generate_series` produces every day in the range so quiet days render as zero
 * rather than vanishing. Without it a line chart silently compresses a
 * three-day gap into one segment and misreports the trend.
 */
export async function getRevenueSeries(tenantId: string, days = 30): Promise<RevenuePoint[]> {
  const rows = await prisma.$queryRaw<Array<{ date: Date; revenue: bigint; orders: bigint }>>`
    SELECT d.day::date AS date,
           COALESCE(SUM(o."totalAmount"), 0)::bigint AS revenue,
           COUNT(o.id)::bigint AS orders
    FROM generate_series(
           (CURRENT_DATE - (${days - 1} || ' days')::interval)::date,
           CURRENT_DATE,
           '1 day'::interval
         ) AS d(day)
    LEFT JOIN orders o
      ON o."tenantId" = ${tenantId}::uuid
     AND o."deletedAt" IS NULL
     AND o.status = ANY(${REVENUE_STATUSES}::"OrderStatus"[])
     AND o."createdAt" >= d.day
     AND o."createdAt" < d.day + '1 day'::interval
    GROUP BY d.day
    ORDER BY d.day
  `;

  return rows.map((r) => ({
    date: r.date.toISOString().slice(0, 10),
    revenue: Number(r.revenue),
    orders: Number(r.orders),
  }));
}

export interface CategorySlice {
  categoryId: string;
  name: string;
  revenue: number;
  quantity: string;
}

export async function getSalesByCategory(
  tenantId: string,
  days = 30,
  limit = 8,
): Promise<CategorySlice[]> {
  const rows = await prisma.$queryRaw<
    Array<{ categoryId: string; name: string; revenue: bigint; quantity: Prisma.Decimal }>
  >`
    SELECT c.id AS "categoryId", c.name,
           SUM(oi."totalAmount")::bigint AS revenue,
           SUM(oi.quantity) AS quantity
    FROM order_items oi
    JOIN orders o          ON o.id = oi."orderId"
    JOIN product_variants v ON v.id = oi."variantId"
    JOIN products p         ON p.id = v."productId"
    JOIN categories c       ON c.id = p."categoryId"
    WHERE o."tenantId" = ${tenantId}::uuid
      AND o."deletedAt" IS NULL
      AND o.status = ANY(${REVENUE_STATUSES}::"OrderStatus"[])
      AND o."createdAt" >= NOW() - (${days} || ' days')::interval
    GROUP BY c.id, c.name
    ORDER BY revenue DESC
    LIMIT ${limit}
  `;

  return rows.map((r) => ({
    categoryId: r.categoryId,
    name: r.name,
    revenue: Number(r.revenue),
    quantity: r.quantity.toString(),
  }));
}

export interface TopProduct {
  variantId: string;
  sku: string;
  name: string;
  revenue: number;
  quantity: string;
}

export async function getTopProducts(
  tenantId: string,
  days = 30,
  limit = 8,
): Promise<TopProduct[]> {
  const rows = await prisma.$queryRaw<
    Array<{ variantId: string; sku: string; name: string; revenue: bigint; quantity: Prisma.Decimal }>
  >`
    SELECT oi."variantId", oi.sku,
           oi."productName" AS name,
           SUM(oi."totalAmount")::bigint AS revenue,
           SUM(oi.quantity) AS quantity
    FROM order_items oi
    JOIN orders o ON o.id = oi."orderId"
    WHERE o."tenantId" = ${tenantId}::uuid
      AND o."deletedAt" IS NULL
      AND o.status = ANY(${REVENUE_STATUSES}::"OrderStatus"[])
      AND o."createdAt" >= NOW() - (${days} || ' days')::interval
    GROUP BY oi."variantId", oi.sku, oi."productName"
    ORDER BY revenue DESC
    LIMIT ${limit}
  `;

  return rows.map((r) => ({
    variantId: r.variantId,
    sku: r.sku,
    name: r.name,
    revenue: Number(r.revenue),
    quantity: r.quantity.toString(),
  }));
}

export interface StatusCount {
  status: OrderStatus;
  count: number;
  value: number;
}

export async function getOrdersByStatus(tenantId: string, days = 30): Promise<StatusCount[]> {
  const rows = await prisma.order.groupBy({
    by: ["status"],
    where: {
      tenantId,
      deletedAt: null,
      createdAt: { gte: new Date(Date.now() - days * 864e5) },
    },
    _count: true,
    _sum: { totalAmount: true },
  });

  return rows
    .map((r) => ({ status: r.status, count: r._count, value: r._sum.totalAmount ?? 0 }))
    .sort((a, b) => b.count - a.count);
}

/* ── Low stock ──────────────────────────────────────────────────────────── */

export interface LowStockRow {
  variantId: string;
  sku: string;
  productName: string;
  variantName: string;
  unit: string;
  available: string;
  threshold: number;
  reorderValue: number;
}

export async function getLowStock(tenantId: string, limit = 20): Promise<LowStockRow[]> {
  const rows = await prisma.$queryRaw<
    Array<{
      variantId: string; sku: string; productName: string; variantName: string;
      unit: string; available: Prisma.Decimal; threshold: number; costPrice: number;
    }>
  >`
    SELECT v.id AS "variantId", v.sku, p.name AS "productName", v.name AS "variantName",
           v.unit::text AS unit,
           SUM(si.quantity - si.reserved) AS available,
           v."lowStockThreshold" AS threshold,
           v."costPrice" AS "costPrice"
    FROM stock_items si
    JOIN product_variants v ON v.id = si."variantId"
    JOIN products p         ON p.id = v."productId"
    WHERE si."tenantId" = ${tenantId}::uuid
      AND v."deletedAt" IS NULL AND v."isActive" = true
    GROUP BY v.id, v.sku, p.name, v.name, v.unit, v."lowStockThreshold", v."costPrice"
    HAVING SUM(si.quantity - si.reserved) <= v."lowStockThreshold"
    ORDER BY (SUM(si.quantity - si.reserved) - v."lowStockThreshold") ASC
    LIMIT ${limit}
  `;

  return rows.map((r) => ({
    variantId: r.variantId,
    sku: r.sku,
    productName: r.productName,
    variantName: r.variantName,
    unit: r.unit,
    available: r.available.toString(),
    threshold: r.threshold,
    // What it would cost to restock back to the threshold — turns an alert into
    // a purchasing decision.
    reorderValue: Math.max(
      0,
      Math.round((r.threshold - r.available.toNumber()) * r.costPrice),
    ),
  }));
}

/* ── Reports ────────────────────────────────────────────────────────────── */

export interface GstSummaryRow {
  hsnCode: string | null;
  taxPercent: string;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  cess: number;
  total: number;
}

/**
 * HSN-wise outward supply summary — the shape GSTR-1 needs.
 *
 * Grouped by HSN *and* rate because one HSN can carry different rates over time,
 * and the return is filed per (HSN, rate) pair.
 */
export async function getGstSummary(
  tenantId: string,
  from: Date,
  to: Date,
): Promise<GstSummaryRow[]> {
  const rows = await prisma.$queryRaw<
    Array<{
      hsnCode: string | null; taxPercent: Prisma.Decimal;
      taxableValue: bigint; cgst: bigint; sgst: bigint; igst: bigint; cess: bigint;
    }>
  >`
    SELECT oi."hsnCode", oi."taxPercent",
           SUM(oi."totalAmount" - oi."taxAmount")::bigint AS "taxableValue",
           SUM(oi."cgstAmount")::bigint AS cgst,
           SUM(oi."sgstAmount")::bigint AS sgst,
           SUM(oi."igstAmount")::bigint AS igst,
           SUM(oi."cessAmount")::bigint AS cess
    FROM order_items oi
    JOIN orders o ON o.id = oi."orderId"
    WHERE o."tenantId" = ${tenantId}::uuid
      AND o."deletedAt" IS NULL
      AND o.status = ANY(${REVENUE_STATUSES}::"OrderStatus"[])
      AND o."createdAt" >= ${from} AND o."createdAt" < ${to}
    GROUP BY oi."hsnCode", oi."taxPercent"
    ORDER BY "taxableValue" DESC
  `;

  return rows.map((r) => {
    const taxable = Number(r.taxableValue);
    const cgst = Number(r.cgst);
    const sgst = Number(r.sgst);
    const igst = Number(r.igst);
    const cess = Number(r.cess);
    return {
      hsnCode: r.hsnCode,
      taxPercent: r.taxPercent.toString(),
      taxableValue: taxable,
      cgst, sgst, igst, cess,
      total: taxable + cgst + sgst + igst + cess,
    };
  });
}

export interface InventoryValuationRow {
  variantId: string;
  sku: string;
  productName: string;
  unit: string;
  quantity: string;
  reserved: string;
  costPrice: number;
  stockValue: number;
}

export async function getInventoryValuation(
  tenantId: string,
  limit = 200,
): Promise<InventoryValuationRow[]> {
  const rows = await prisma.$queryRaw<
    Array<{
      variantId: string; sku: string; productName: string; unit: string;
      quantity: Prisma.Decimal; reserved: Prisma.Decimal; costPrice: number;
    }>
  >`
    SELECT v.id AS "variantId", v.sku, p.name AS "productName", v.unit::text AS unit,
           SUM(si.quantity) AS quantity, SUM(si.reserved) AS reserved,
           v."costPrice" AS "costPrice"
    FROM stock_items si
    JOIN product_variants v ON v.id = si."variantId"
    JOIN products p         ON p.id = v."productId"
    WHERE si."tenantId" = ${tenantId}::uuid AND v."deletedAt" IS NULL
    GROUP BY v.id, v.sku, p.name, v.unit, v."costPrice"
    HAVING SUM(si.quantity) > 0
    ORDER BY SUM(si.quantity) * v."costPrice" DESC
    LIMIT ${limit}
  `;

  return rows.map((r) => ({
    variantId: r.variantId,
    sku: r.sku,
    productName: r.productName,
    unit: r.unit,
    quantity: r.quantity.toString(),
    reserved: r.reserved.toString(),
    costPrice: r.costPrice,
    stockValue: Math.round(r.quantity.toNumber() * r.costPrice),
  }));
}

export interface ReceivableAgeingRow {
  customerProfileId: string;
  code: string;
  name: string;
  outstanding: number;
  creditLimit: number;
  current: number;
  days30: number;
  days60: number;
  days90plus: number;
}

/**
 * Receivables ageing.
 *
 * Buckets are computed from unpaid ledger entries' due dates, not from the
 * customer's cached balance — the cache tells you *how much* is owed, the ledger
 * tells you *how overdue* it is, and only the second one drives collections.
 */
export async function getReceivablesAgeing(tenantId: string): Promise<ReceivableAgeingRow[]> {
  const rows = await prisma.$queryRaw<
    Array<{
      customerProfileId: string; code: string; name: string;
      outstanding: number; creditLimit: number;
      current: bigint; days30: bigint; days60: bigint; days90plus: bigint;
    }>
  >`
    SELECT cp.id AS "customerProfileId", cp.code,
           COALESCE(cp."companyName", u."firstName" || ' ' || COALESCE(u."lastName", '')) AS name,
           cp."outstandingAmount" AS outstanding,
           cp."creditLimit" AS "creditLimit",
           COALESCE(SUM(CASE WHEN cle."dueDate" IS NULL OR cle."dueDate" >= CURRENT_DATE THEN cle.amount ELSE 0 END), 0)::bigint AS current,
           COALESCE(SUM(CASE WHEN cle."dueDate" <  CURRENT_DATE AND cle."dueDate" >= CURRENT_DATE - 30 THEN cle.amount ELSE 0 END), 0)::bigint AS days30,
           COALESCE(SUM(CASE WHEN cle."dueDate" <  CURRENT_DATE - 30 AND cle."dueDate" >= CURRENT_DATE - 60 THEN cle.amount ELSE 0 END), 0)::bigint AS days60,
           COALESCE(SUM(CASE WHEN cle."dueDate" <  CURRENT_DATE - 60 THEN cle.amount ELSE 0 END), 0)::bigint AS days90plus
    FROM customer_profiles cp
    JOIN memberships m ON m.id = cp."membershipId"
    JOIN users u       ON u.id = m."userId"
    LEFT JOIN credit_ledger_entries cle
      ON cle."customerProfileId" = cp.id AND cle.type = 'INVOICE'
    WHERE cp."tenantId" = ${tenantId}::uuid
      AND cp."deletedAt" IS NULL
      AND cp."outstandingAmount" > 0
    GROUP BY cp.id, cp.code, name, cp."outstandingAmount", cp."creditLimit"
    ORDER BY cp."outstandingAmount" DESC
  `;

  return rows.map((r) => ({
    customerProfileId: r.customerProfileId,
    code: r.code,
    name: r.name.trim(),
    outstanding: r.outstanding,
    creditLimit: r.creditLimit,
    current: Number(r.current),
    days30: Number(r.days30),
    days60: Number(r.days60),
    days90plus: Number(r.days90plus),
  }));
}

function startOfDay(d: Date): Date {
  const copy = new Date(d);
  copy.setHours(0, 0, 0, 0);
  return copy;
}
