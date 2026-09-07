import {
  GoodsReceiptStatus,
  Prisma,
  PurchaseOrderStatus,
  StockMovementType,
} from "@prisma/client";
import { withTenantTransaction, type PrismaTx } from "@/lib/prisma";
import { BadRequestError, InvalidStateTransitionError, NotFoundError } from "@/lib/errors";
import { multiplyPaise, percentOf } from "@/lib/money";
import { nextDocumentNumber } from "@/modules/invoice/number-sequence.service";
import { addStock } from "@/modules/inventory/stock.service";
import { writeAuditLog } from "@/shared/audit";

/**
 * Procurement: purchase orders and goods receipt.
 *
 * The inbound half of the stock ledger. Everything that increases stock funnels
 * through `addStock()` — the same function the returns flow uses — so there is
 * exactly one code path that can move stock upward, and it always writes a
 * movement row.
 */

const PO_TRANSITIONS: Record<PurchaseOrderStatus, readonly PurchaseOrderStatus[]> = {
  [PurchaseOrderStatus.DRAFT]: [PurchaseOrderStatus.PENDING_APPROVAL, PurchaseOrderStatus.CANCELLED],
  [PurchaseOrderStatus.PENDING_APPROVAL]: [PurchaseOrderStatus.APPROVED, PurchaseOrderStatus.CANCELLED],
  [PurchaseOrderStatus.APPROVED]: [PurchaseOrderStatus.SENT_TO_SUPPLIER, PurchaseOrderStatus.CANCELLED],
  [PurchaseOrderStatus.SENT_TO_SUPPLIER]: [
    PurchaseOrderStatus.PARTIALLY_RECEIVED,
    PurchaseOrderStatus.RECEIVED,
    PurchaseOrderStatus.CANCELLED,
  ],
  [PurchaseOrderStatus.PARTIALLY_RECEIVED]: [PurchaseOrderStatus.RECEIVED, PurchaseOrderStatus.CLOSED],
  [PurchaseOrderStatus.RECEIVED]: [PurchaseOrderStatus.CLOSED],
  [PurchaseOrderStatus.CANCELLED]: [],
  [PurchaseOrderStatus.CLOSED]: [],
};

function assertPoTransition(from: PurchaseOrderStatus, to: PurchaseOrderStatus): void {
  if (!PO_TRANSITIONS[from].includes(to)) {
    throw new InvalidStateTransitionError({ entity: "purchase order", from, to });
  }
}

/* ── Purchase orders ────────────────────────────────────────────────────── */

export interface CreatePurchaseOrderInput {
  tenantId: string;
  supplierId: string;
  warehouseId: string;
  expectedDeliveryAt?: Date;
  notes?: string;
  lines: Array<{
    variantId: string;
    quantity: Prisma.Decimal;
    /** Paise. The supplier's price, which is not the variant's current cost. */
    unitPrice: number;
    taxPercent?: number;
  }>;
  createdByMembershipId: string;
}

export async function createPurchaseOrder(input: CreatePurchaseOrderInput) {
  if (input.lines.length === 0) {
    throw new BadRequestError("A purchase order needs at least one line");
  }

  return withTenantTransaction(input.tenantId, async (tx) => {
    const supplier = await tx.supplier.findFirst({
      where: { id: input.supplierId, tenantId: input.tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!supplier) throw new NotFoundError("Supplier");

    const priced = [];
    let subtotal = 0;
    let taxAmount = 0;

    for (const line of input.lines) {
      if (line.quantity.lessThanOrEqualTo(0)) {
        throw new BadRequestError("Quantity must be greater than zero");
      }
      const variant = await tx.productVariant.findFirst({
        where: { id: line.variantId, tenantId: input.tenantId, deletedAt: null },
        select: { id: true, product: { select: { taxRate: { select: { ratePercent: true } } } } },
      });
      if (!variant) throw new NotFoundError("Product variant");

      const lineSubtotal = multiplyPaise(line.unitPrice, line.quantity);
      const rate = line.taxPercent ?? Number(variant.product.taxRate?.ratePercent ?? 0);
      const lineTax = percentOf(lineSubtotal, rate);

      subtotal += lineSubtotal;
      taxAmount += lineTax;

      priced.push({
        variantId: line.variantId,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        taxPercent: new Prisma.Decimal(rate),
        taxAmount: lineTax,
        totalAmount: lineSubtotal + lineTax,
      });
    }

    const poNumber = await nextDocumentNumber(tx, input.tenantId, "PURCHASE_ORDER");

    const po = await tx.purchaseOrder.create({
      data: {
        tenantId: input.tenantId,
        supplierId: input.supplierId,
        warehouseId: input.warehouseId,
        poNumber,
        status: PurchaseOrderStatus.DRAFT,
        subtotal,
        taxAmount,
        totalAmount: subtotal + taxAmount,
        expectedDeliveryAt: input.expectedDeliveryAt ?? null,
        notes: input.notes ?? null,
        createdByMembershipId: input.createdByMembershipId,
        items: { create: priced },
      },
      include: { items: true, supplier: { select: { name: true, code: true } } },
    });

    await writeAuditLog(tx, {
      tenantId: input.tenantId,
      membershipId: input.createdByMembershipId,
      action: "purchase_order.created",
      entityType: "PurchaseOrder",
      entityId: po.id,
      after: { poNumber, totalAmount: po.totalAmount },
    });

    return po;
  });
}

export async function transitionPurchaseOrder(
  tenantId: string,
  purchaseOrderId: string,
  to: PurchaseOrderStatus,
  membershipId: string,
) {
  return withTenantTransaction(tenantId, async (tx) => {
    const po = await tx.purchaseOrder.findFirst({
      where: { id: purchaseOrderId, tenantId },
      select: { id: true, status: true, poNumber: true },
    });
    if (!po) throw new NotFoundError("Purchase order");

    assertPoTransition(po.status, to);

    const updated = await tx.purchaseOrder.update({
      where: { id: po.id },
      data: {
        status: to,
        ...(to === PurchaseOrderStatus.APPROVED
          ? { approvedByMembershipId: membershipId, approvedAt: new Date() }
          : {}),
        ...(to === PurchaseOrderStatus.SENT_TO_SUPPLIER ? { sentAt: new Date() } : {}),
      },
    });

    await writeAuditLog(tx, {
      tenantId, membershipId,
      action: `purchase_order.${to.toLowerCase()}`,
      entityType: "PurchaseOrder", entityId: po.id,
      before: { status: po.status }, after: { status: to },
    });

    return updated;
  });
}

/* ── Goods receipt ──────────────────────────────────────────────────────── */

export interface CreateGoodsReceiptInput {
  tenantId: string;
  purchaseOrderId?: string;
  supplierId: string;
  warehouseId: string;
  supplierInvoiceNo?: string;
  supplierInvoiceDate?: Date;
  lines: Array<{
    variantId: string;
    quantityReceived: Prisma.Decimal;
    quantityRejected?: Prisma.Decimal;
    unitCost: number;
    batchNumber?: string;
    expiresAt?: Date;
  }>;
  receivedByMembershipId: string;
}

/**
 * Record a goods receipt and move the stock in.
 *
 * Short supply is the norm in this trade, not an error: the supplier sends 180
 * bags against a PO for 200 because that is what fit on the truck. We record
 * what actually arrived, flag the discrepancy, and leave the PO partially
 * received — refusing the receipt because it does not match the PO would just
 * mean the stock never gets counted.
 */
export async function createGoodsReceipt(input: CreateGoodsReceiptInput) {
  if (input.lines.length === 0) {
    throw new BadRequestError("A goods receipt needs at least one line");
  }

  return withTenantTransaction(
    input.tenantId,
    async (tx) => {
      const grnNumber = await nextDocumentNumber(tx, input.tenantId, "GRN");

      const po = input.purchaseOrderId
        ? await tx.purchaseOrder.findFirst({
            where: { id: input.purchaseOrderId, tenantId: input.tenantId },
            include: { items: true },
          })
        : null;

      if (input.purchaseOrderId && !po) throw new NotFoundError("Purchase order");

      let hasDiscrepancy = false;
      const items = [];

      for (const line of input.lines) {
        if (line.quantityReceived.lessThanOrEqualTo(0)) {
          throw new BadRequestError("Received quantity must be greater than zero");
        }

        const ordered = po?.items.find((i) => i.variantId === line.variantId);
        if (ordered && !ordered.quantity.equals(line.quantityReceived)) {
          hasDiscrepancy = true;
        }

        items.push({
          variantId: line.variantId,
          quantityOrdered: ordered?.quantity ?? null,
          quantityReceived: line.quantityReceived,
          quantityRejected: line.quantityRejected ?? new Prisma.Decimal(0),
          unitCost: line.unitCost,
          batchNumber: line.batchNumber ?? null,
          expiresAt: line.expiresAt ?? null,
        });
      }

      const grn = await tx.goodsReceipt.create({
        data: {
          tenantId: input.tenantId,
          purchaseOrderId: input.purchaseOrderId ?? null,
          supplierId: input.supplierId,
          warehouseId: input.warehouseId,
          grnNumber,
          status: GoodsReceiptStatus.COMPLETED,
          supplierInvoiceNo: input.supplierInvoiceNo ?? null,
          supplierInvoiceDate: input.supplierInvoiceDate ?? null,
          hasDiscrepancy,
          receivedByMembershipId: input.receivedByMembershipId,
          items: { create: items },
        },
        include: { items: true },
      });

      // Stock moves only for accepted quantity. Rejected goods are recorded on
      // the GRN for the supplier debit note but never enter saleable stock.
      for (const line of input.lines) {
        const accepted = line.quantityReceived.minus(line.quantityRejected ?? 0);
        if (accepted.lessThanOrEqualTo(0)) continue;

        await addStock(tx, input.tenantId, {
          variantId: line.variantId,
          warehouseId: input.warehouseId,
          quantity: accepted,
          unitCost: line.unitCost,
          type: StockMovementType.PURCHASE_IN,
          batchNumber: line.batchNumber,
          expiresAt: line.expiresAt,
          supplierId: input.supplierId,
          reference: { type: "GOODS_RECEIPT", id: grn.id },
          membershipId: input.receivedByMembershipId,
        });
      }

      if (po) {
        await reconcilePurchaseOrder(tx, po.id, input.lines);
      }

      await writeAuditLog(tx, {
        tenantId: input.tenantId,
        membershipId: input.receivedByMembershipId,
        action: "goods_receipt.created",
        entityType: "GoodsReceipt",
        entityId: grn.id,
        after: { grnNumber, lines: input.lines.length, hasDiscrepancy },
      });

      return grn;
    },
    // Receiving a large delivery touches many stock rows, batches and movement
    // inserts; the default 15s can be tight for a 60-line truckload.
    { timeout: 30_000 },
  );
}

/**
 * Update received quantities on the PO and advance its status.
 * A PO is RECEIVED only when every line is fully satisfied; anything less is
 * PARTIALLY_RECEIVED so the buyer can see what is still owed.
 */
async function reconcilePurchaseOrder(
  tx: PrismaTx,
  purchaseOrderId: string,
  lines: CreateGoodsReceiptInput["lines"],
): Promise<void> {
  for (const line of lines) {
    await tx.purchaseOrderItem.updateMany({
      where: { purchaseOrderId, variantId: line.variantId },
      data: { quantityReceived: { increment: line.quantityReceived } },
    });
  }

  const items = await tx.purchaseOrderItem.findMany({
    where: { purchaseOrderId },
    select: { quantity: true, quantityReceived: true },
  });

  const fullyReceived = items.every((i) => i.quantityReceived.greaterThanOrEqualTo(i.quantity));
  const anyReceived = items.some((i) => i.quantityReceived.greaterThan(0));

  const po = await tx.purchaseOrder.findUniqueOrThrow({
    where: { id: purchaseOrderId },
    select: { status: true },
  });

  const next = fullyReceived
    ? PurchaseOrderStatus.RECEIVED
    : anyReceived
      ? PurchaseOrderStatus.PARTIALLY_RECEIVED
      : po.status;

  // Only write if it is a legal move — a receipt against a DRAFT PO should not
  // silently skip the approval step.
  if (next !== po.status && PO_TRANSITIONS[po.status].includes(next)) {
    await tx.purchaseOrder.update({ where: { id: purchaseOrderId }, data: { status: next } });
  }
}

/* ── Suppliers ──────────────────────────────────────────────────────────── */

export async function createSupplier(input: {
  tenantId: string;
  name: string;
  phone: string;
  companyName?: string;
  email?: string;
  gstin?: string;
  stateCode?: string;
  city?: string;
  creditDays?: number;
}) {
  return withTenantTransaction(input.tenantId, async (tx) => {
    const count = await tx.supplier.count({ where: { tenantId: input.tenantId } });
    return tx.supplier.create({
      data: {
        tenantId: input.tenantId,
        code: `SUP-${String(count + 1).padStart(4, "0")}`,
        name: input.name,
        companyName: input.companyName ?? null,
        phone: input.phone,
        email: input.email ?? null,
        gstin: input.gstin ?? null,
        stateCode: input.stateCode ?? null,
        city: input.city ?? null,
        creditDays: input.creditDays ?? 0,
      },
    });
  });
}
