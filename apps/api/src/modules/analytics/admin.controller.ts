import type { Request, Response } from "express";
import { Prisma, PurchaseOrderStatus, StockAdjustmentReason, StockMovementType } from "@prisma/client";
import { z } from "zod";
import { prisma, withTenantTransaction } from "@/lib/prisma";
import { NotFoundError, UnauthorizedError } from "@/lib/errors";
import { buildPage, cursorArgs, cursorPaginationSchema } from "@/shared/pagination";
import { writeAuditLog } from "@/shared/audit";
import { addStock } from "@/modules/inventory/stock.service";
import * as analytics from "./analytics.service";
import * as procurement from "@/modules/procurement/procurement.service";

/**
 * Admin surface: dashboard, inventory, procurement, reports.
 *
 * Every handler is permission-gated at the route table. Nothing here trusts the
 * client for a tenant — it always comes from the verified token.
 */

function auth(req: Request) {
  if (!req.auth) throw new UnauthorizedError();
  return req.auth;
}

const daysSchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
});

/* ── Dashboard ──────────────────────────────────────────────────────────── */

export const dashboardQuerySchema = daysSchema;

export async function getDashboard(req: Request, res: Response): Promise<void> {
  const { tenantId } = auth(req);
  const { days } = req.query as unknown as z.infer<typeof dashboardQuerySchema>;

  // Fired in parallel: six independent aggregates, and the dashboard is the
  // first screen a shop owner opens every morning.
  const [summary, revenueSeries, salesByCategory, topProducts, ordersByStatus, lowStock] =
    await Promise.all([
      analytics.getDashboardSummary(tenantId, days),
      analytics.getRevenueSeries(tenantId, days),
      analytics.getSalesByCategory(tenantId, days),
      analytics.getTopProducts(tenantId, days),
      analytics.getOrdersByStatus(tenantId, days),
      analytics.getLowStock(tenantId, 10),
    ]);

  res.json({ days, summary, revenueSeries, salesByCategory, topProducts, ordersByStatus, lowStock });
}

/* ── Inventory ──────────────────────────────────────────────────────────── */

export const inventoryQuerySchema = cursorPaginationSchema.extend({
  search: z.string().trim().max(120).optional(),
  warehouseId: z.string().uuid().optional(),
  lowOnly: z.coerce.boolean().optional(),
});

export async function listInventory(req: Request, res: Response): Promise<void> {
  const { tenantId } = auth(req);
  const q = req.query as unknown as z.infer<typeof inventoryQuerySchema>;

  const rows = await prisma.productVariant.findMany({
    where: {
      tenantId,
      deletedAt: null,
      isActive: true,
      ...(q.search
        ? {
            OR: [
              { sku: { contains: q.search, mode: "insensitive" } },
              { name: { contains: q.search, mode: "insensitive" } },
              { product: { name: { contains: q.search, mode: "insensitive" } } },
            ],
          }
        : {}),
    },
    orderBy: [{ sku: "asc" }],
    select: {
      id: true, sku: true, name: true, unit: true, costPrice: true,
      sellingPrice: true, lowStockThreshold: true,
      product: { select: { name: true, category: { select: { name: true } } } },
      stockItems: {
        ...(q.warehouseId ? { where: { warehouseId: q.warehouseId } } : {}),
        select: {
          quantity: true, reserved: true, binLocation: true,
          warehouse: { select: { id: true, name: true, code: true } },
        },
      },
    },
    ...cursorArgs(q.cursor, q.limit),
  });

  const page = buildPage(rows, q.limit);

  const mapped = page.data.map((v) => {
    const quantity = v.stockItems.reduce((a, s) => a.plus(s.quantity), new Prisma.Decimal(0));
    const reserved = v.stockItems.reduce((a, s) => a.plus(s.reserved), new Prisma.Decimal(0));
    const available = quantity.minus(reserved);
    return {
      variantId: v.id,
      sku: v.sku,
      productName: v.product.name,
      variantName: v.name,
      category: v.product.category.name,
      unit: v.unit,
      quantity: quantity.toString(),
      reserved: reserved.toString(),
      available: available.toString(),
      lowStockThreshold: v.lowStockThreshold,
      isLow: available.lessThanOrEqualTo(v.lowStockThreshold),
      costPrice: v.costPrice,
      sellingPrice: v.sellingPrice,
      stockValue: Math.round(quantity.toNumber() * v.costPrice),
      warehouses: v.stockItems.map((s) => ({
        id: s.warehouse.id,
        name: s.warehouse.name,
        code: s.warehouse.code,
        quantity: s.quantity.toString(),
        reserved: s.reserved.toString(),
        binLocation: s.binLocation,
      })),
    };
  });

  res.json({ ...page, data: q.lowOnly ? mapped.filter((r) => r.isLow) : mapped });
}

export const adjustStockSchema = z.object({
  warehouseId: z.string().uuid(),
  reason: z.nativeEnum(StockAdjustmentReason),
  notes: z.string().max(500).optional(),
  lines: z
    .array(
      z.object({
        variantId: z.string().uuid(),
        // Signed: positive adds, negative removes. A single field avoids the
        // "did they mean add 5 or set to 5?" ambiguity of a bare quantity.
        difference: z.number().refine((n) => n !== 0, "Difference cannot be zero"),
      }),
    )
    .min(1),
});

export async function adjustStock(req: Request, res: Response): Promise<void> {
  const { tenantId, membershipId } = auth(req);
  const input = req.body as z.infer<typeof adjustStockSchema>;

  const adjustment = await withTenantTransaction(tenantId, async (tx) => {
    const count = await tx.stockAdjustment.count({ where: { tenantId } });
    const adjustmentNumber = `ADJ-${String(count + 1).padStart(5, "0")}`;

    const created = await tx.stockAdjustment.create({
      data: {
        tenantId,
        warehouseId: input.warehouseId,
        adjustmentNumber,
        reason: input.reason,
        notes: input.notes ?? null,
        createdByMembershipId: membershipId,
      },
    });

    for (const line of input.lines) {
      const stock = await tx.stockItem.findFirst({
        where: { tenantId, variantId: line.variantId, warehouseId: input.warehouseId },
        select: { quantity: true },
      });
      const variant = await tx.productVariant.findFirst({
        where: { id: line.variantId, tenantId },
        select: { costPrice: true },
      });
      if (!variant) throw new NotFoundError("Product variant");

      const before = stock?.quantity ?? new Prisma.Decimal(0);
      const diff = new Prisma.Decimal(line.difference);

      // Reuse addStock for both directions — it owns the ledger write, the
      // moving-average recompute and the version guard. A bespoke decrement
      // here would be a second code path that can drift.
      await addStock(tx, tenantId, {
        variantId: line.variantId,
        warehouseId: input.warehouseId,
        quantity: diff,
        unitCost: variant.costPrice,
        type: diff.greaterThan(0)
          ? StockMovementType.ADJUSTMENT_IN
          : StockMovementType.ADJUSTMENT_OUT,
        reference: { type: "ADJUSTMENT", id: created.id },
        membershipId,
      });

      await tx.stockAdjustmentItem.create({
        data: {
          adjustmentId: created.id,
          variantId: line.variantId,
          quantityBefore: before,
          quantityAfter: before.plus(diff),
          difference: diff,
          valueImpact: Math.round(diff.toNumber() * variant.costPrice),
        },
      });
    }

    await writeAuditLog(tx, {
      tenantId, membershipId,
      action: "stock.adjusted",
      entityType: "StockAdjustment",
      entityId: created.id,
      after: { adjustmentNumber, reason: input.reason, lines: input.lines.length },
    });

    return created;
  });

  res.status(201).json(adjustment);
}

/* ── Suppliers & procurement ────────────────────────────────────────────── */

export const createSupplierSchema = z.object({
  name: z.string().min(1).max(160).trim(),
  phone: z.string().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit mobile number"),
  companyName: z.string().max(200).optional(),
  email: z.string().email().optional(),
  gstin: z.string().length(15).optional(),
  stateCode: z.string().length(2).optional(),
  city: z.string().max(80).optional(),
  creditDays: z.coerce.number().int().min(0).max(180).optional(),
});

export async function listSuppliers(req: Request, res: Response): Promise<void> {
  const { tenantId } = auth(req);
  const data = await prisma.supplier.findMany({
    where: { tenantId, deletedAt: null, isActive: true },
    orderBy: { name: "asc" },
    select: {
      id: true, code: true, name: true, companyName: true, phone: true,
      gstin: true, city: true, creditDays: true, outstandingAmount: true,
      _count: { select: { purchaseOrders: true } },
    },
  });
  res.json({ data });
}

export async function createSupplier(req: Request, res: Response): Promise<void> {
  const { tenantId } = auth(req);
  const input = req.body as z.infer<typeof createSupplierSchema>;
  res.status(201).json(await procurement.createSupplier({ tenantId, ...input }));
}

export const createPurchaseOrderSchema = z.object({
  supplierId: z.string().uuid(),
  warehouseId: z.string().uuid(),
  expectedDeliveryAt: z.coerce.date().optional(),
  notes: z.string().max(1000).optional(),
  lines: z
    .array(
      z.object({
        variantId: z.string().uuid(),
        quantity: z.coerce.number().positive(),
        unitPrice: z.number().int().nonnegative(), // paise
        taxPercent: z.number().min(0).max(50).optional(),
      }),
    )
    .min(1),
});

export async function createPurchaseOrder(req: Request, res: Response): Promise<void> {
  const { tenantId, membershipId } = auth(req);
  const input = req.body as z.infer<typeof createPurchaseOrderSchema>;

  const po = await procurement.createPurchaseOrder({
    tenantId,
    supplierId: input.supplierId,
    warehouseId: input.warehouseId,
    expectedDeliveryAt: input.expectedDeliveryAt,
    notes: input.notes,
    createdByMembershipId: membershipId,
    lines: input.lines.map((l) => ({
      variantId: l.variantId,
      quantity: new Prisma.Decimal(l.quantity),
      unitPrice: l.unitPrice,
      taxPercent: l.taxPercent,
    })),
  });

  res.status(201).json(po);
}

export const listPurchaseOrdersSchema = cursorPaginationSchema.extend({
  status: z.nativeEnum(PurchaseOrderStatus).optional(),
});

export async function listPurchaseOrders(req: Request, res: Response): Promise<void> {
  const { tenantId } = auth(req);
  const q = req.query as unknown as z.infer<typeof listPurchaseOrdersSchema>;

  const rows = await prisma.purchaseOrder.findMany({
    where: { tenantId, ...(q.status ? { status: q.status } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    select: {
      id: true, poNumber: true, status: true, totalAmount: true,
      expectedDeliveryAt: true, createdAt: true,
      supplier: { select: { id: true, name: true, code: true } },
      warehouse: { select: { name: true } },
      _count: { select: { items: true } },
    },
    ...cursorArgs(q.cursor, q.limit),
  });

  res.json(buildPage(rows, q.limit));
}

export const poParamsSchema = z.object({ id: z.string().uuid() });
export const poTransitionSchema = z.object({ status: z.nativeEnum(PurchaseOrderStatus) });

export async function transitionPurchaseOrder(req: Request, res: Response): Promise<void> {
  const { tenantId, membershipId } = auth(req);
  const { id } = req.params as z.infer<typeof poParamsSchema>;
  const { status } = req.body as z.infer<typeof poTransitionSchema>;
  res.json(await procurement.transitionPurchaseOrder(tenantId, id, status, membershipId));
}

export const createGoodsReceiptSchema = z.object({
  purchaseOrderId: z.string().uuid().optional(),
  supplierId: z.string().uuid(),
  warehouseId: z.string().uuid(),
  supplierInvoiceNo: z.string().max(80).optional(),
  supplierInvoiceDate: z.coerce.date().optional(),
  lines: z
    .array(
      z.object({
        variantId: z.string().uuid(),
        quantityReceived: z.coerce.number().positive(),
        quantityRejected: z.coerce.number().nonnegative().optional(),
        unitCost: z.number().int().nonnegative(),
        batchNumber: z.string().max(64).optional(),
        expiresAt: z.coerce.date().optional(),
      }),
    )
    .min(1),
});

export async function createGoodsReceipt(req: Request, res: Response): Promise<void> {
  const { tenantId, membershipId } = auth(req);
  const input = req.body as z.infer<typeof createGoodsReceiptSchema>;

  const grn = await procurement.createGoodsReceipt({
    tenantId,
    purchaseOrderId: input.purchaseOrderId,
    supplierId: input.supplierId,
    warehouseId: input.warehouseId,
    supplierInvoiceNo: input.supplierInvoiceNo,
    supplierInvoiceDate: input.supplierInvoiceDate,
    receivedByMembershipId: membershipId,
    lines: input.lines.map((l) => ({
      variantId: l.variantId,
      quantityReceived: new Prisma.Decimal(l.quantityReceived),
      quantityRejected: l.quantityRejected ? new Prisma.Decimal(l.quantityRejected) : undefined,
      unitCost: l.unitCost,
      batchNumber: l.batchNumber,
      expiresAt: l.expiresAt,
    })),
  });

  res.status(201).json(grn);
}

/* ── Warehouses & customers ─────────────────────────────────────────────── */

export async function listWarehouses(req: Request, res: Response): Promise<void> {
  const { tenantId } = auth(req);
  const data = await prisma.warehouse.findMany({
    where: { tenantId, deletedAt: null, isActive: true },
    orderBy: [{ isDefault: "desc" }, { name: "asc" }],
    select: { id: true, name: true, code: true, isDefault: true, city: true },
  });
  res.json({ data });
}

export const customersQuerySchema = cursorPaginationSchema;

export async function listCustomers(req: Request, res: Response): Promise<void> {
  const { tenantId } = auth(req);
  const q = req.query as unknown as z.infer<typeof customersQuerySchema>;

  const rows = await prisma.customerProfile.findMany({
    where: { tenantId, deletedAt: null },
    orderBy: [{ outstandingAmount: "desc" }, { id: "asc" }],
    select: {
      id: true, code: true, customerType: true, companyName: true, gstin: true,
      creditLimit: true, outstandingAmount: true, creditDays: true,
      isCreditBlocked: true, totalOrders: true, lifetimeValue: true, lastOrderAt: true,
      membership: {
        select: { user: { select: { firstName: true, lastName: true, phone: true, email: true } } },
      },
    },
    ...cursorArgs(q.cursor, q.limit),
  });

  const page = buildPage(rows, q.limit);
  res.json({
    ...page,
    data: page.data.map((c) => ({
      ...c,
      // BigInt does not survive JSON.stringify — serialise at the boundary.
      lifetimeValue: Number(c.lifetimeValue),
      name: `${c.membership.user.firstName} ${c.membership.user.lastName ?? ""}`.trim(),
      phone: c.membership.user.phone,
      email: c.membership.user.email,
      creditUsedPercent:
        c.creditLimit > 0 ? Math.round((c.outstandingAmount / c.creditLimit) * 100) : null,
    })),
  });
}

/* ── Reports ────────────────────────────────────────────────────────────── */

export const reportRangeSchema = z.object({
  from: z.coerce.date(),
  to: z.coerce.date(),
});

export async function gstReport(req: Request, res: Response): Promise<void> {
  const { tenantId } = auth(req);
  const { from, to } = req.query as unknown as z.infer<typeof reportRangeSchema>;
  const rows = await analytics.getGstSummary(tenantId, from, to);

  res.json({
    from, to, rows,
    totals: rows.reduce(
      (acc, r) => ({
        taxableValue: acc.taxableValue + r.taxableValue,
        cgst: acc.cgst + r.cgst,
        sgst: acc.sgst + r.sgst,
        igst: acc.igst + r.igst,
        cess: acc.cess + r.cess,
        total: acc.total + r.total,
      }),
      { taxableValue: 0, cgst: 0, sgst: 0, igst: 0, cess: 0, total: 0 },
    ),
  });
}

export async function inventoryReport(req: Request, res: Response): Promise<void> {
  const { tenantId } = auth(req);
  const rows = await analytics.getInventoryValuation(tenantId);
  res.json({
    rows,
    totals: { stockValue: rows.reduce((a, r) => a + r.stockValue, 0), skus: rows.length },
  });
}

export async function receivablesReport(req: Request, res: Response): Promise<void> {
  const { tenantId } = auth(req);
  const rows = await analytics.getReceivablesAgeing(tenantId);
  res.json({
    rows,
    totals: rows.reduce(
      (acc, r) => ({
        outstanding: acc.outstanding + r.outstanding,
        current: acc.current + r.current,
        days30: acc.days30 + r.days30,
        days60: acc.days60 + r.days60,
        days90plus: acc.days90plus + r.days90plus,
      }),
      { outstanding: 0, current: 0, days30: 0, days60: 0, days90plus: 0 },
    ),
  });
}
