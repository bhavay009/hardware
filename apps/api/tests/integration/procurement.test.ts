import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Prisma, PurchaseOrderStatus } from "@prisma/client";
import {
  createGoodsReceipt,
  createPurchaseOrder,
  createSupplier,
  transitionPurchaseOrder,
} from "@/modules/procurement/procurement.service";
import { InvalidStateTransitionError } from "@/lib/errors";
import { ensureTestDatabase, prisma, resetDatabase, seedWorld, stockState, type TestWorld } from "../helpers/db";

/**
 * Procurement — the inbound half of the stock ledger.
 *
 * The behaviour that matters here is short supply: a supplier sends 180 bags
 * against a PO for 200 because that is what fit on the truck. Refusing the
 * receipt would mean the stock never gets counted, so we record what arrived,
 * flag it, and move only the accepted quantity.
 */

let world: TestWorld;
let supplierId: string;

beforeAll(() => ensureTestDatabase());
afterAll(async () => prisma.$disconnect());

beforeEach(async () => {
  await resetDatabase();
  world = await seedWorld();
  const supplier = await createSupplier({
    tenantId: world.tenantId,
    name: "Shree Cement Depot",
    phone: "9812345678",
    gstin: "08AABCS1234K1Z9",
    stateCode: "08",
    creditDays: 30,
  });
  supplierId = supplier.id;
});

async function makePo(quantity = 200, unitPrice = 35000) {
  return createPurchaseOrder({
    tenantId: world.tenantId,
    supplierId,
    warehouseId: world.warehouseId,
    createdByMembershipId: world.adminUser.membershipId,
    lines: [{ variantId: world.variantId, quantity: new Prisma.Decimal(quantity), unitPrice }],
  });
}

describe("purchase orders", () => {
  it("prices lines with tax and allocates a gapless PO number", async () => {
    const po = await makePo();
    expect(po.poNumber).toMatch(/^PO\/\d{4}-\d{2}\/00001$/);
    expect(po.subtotal).toBe(7000000);   // 200 × ₹350
    expect(po.taxAmount).toBe(1260000);  // 18%
    expect(po.totalAmount).toBe(8260000);
    expect(po.status).toBe(PurchaseOrderStatus.DRAFT);
  });

  it("walks the approval chain", async () => {
    const po = await makePo();
    for (const status of [
      PurchaseOrderStatus.PENDING_APPROVAL,
      PurchaseOrderStatus.APPROVED,
      PurchaseOrderStatus.SENT_TO_SUPPLIER,
    ]) {
      const updated = await transitionPurchaseOrder(world.tenantId, po.id, status, world.adminUser.membershipId);
      expect(updated.status).toBe(status);
    }
  });

  it("refuses to skip approval", async () => {
    const po = await makePo();
    await expect(
      transitionPurchaseOrder(world.tenantId, po.id, PurchaseOrderStatus.SENT_TO_SUPPLIER, world.adminUser.membershipId),
    ).rejects.toThrow(InvalidStateTransitionError);
  });

  it("refuses to move backwards", async () => {
    const po = await makePo();
    await transitionPurchaseOrder(world.tenantId, po.id, PurchaseOrderStatus.PENDING_APPROVAL, world.adminUser.membershipId);
    await transitionPurchaseOrder(world.tenantId, po.id, PurchaseOrderStatus.APPROVED, world.adminUser.membershipId);
    await expect(
      transitionPurchaseOrder(world.tenantId, po.id, PurchaseOrderStatus.DRAFT, world.adminUser.membershipId),
    ).rejects.toThrow(InvalidStateTransitionError);
  });

  it("records who approved it and when", async () => {
    const po = await makePo();
    await transitionPurchaseOrder(world.tenantId, po.id, PurchaseOrderStatus.PENDING_APPROVAL, world.adminUser.membershipId);
    await transitionPurchaseOrder(world.tenantId, po.id, PurchaseOrderStatus.APPROVED, world.adminUser.membershipId);

    const row = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } });
    expect(row.approvedByMembershipId).toBe(world.adminUser.membershipId);
    expect(row.approvedAt).toBeInstanceOf(Date);
  });
});

describe("goods receipt", () => {
  it("moves stock in and keeps the ledger invariant", async () => {
    await createGoodsReceipt({
      tenantId: world.tenantId,
      supplierId,
      warehouseId: world.warehouseId,
      receivedByMembershipId: world.adminUser.membershipId,
      lines: [{ variantId: world.variantId, quantityReceived: new Prisma.Decimal(200), unitCost: 35000 }],
    });

    const s = await stockState(world.variantId);
    expect(s.cached).toBe(1200);
    expect(s.ledger).toBe(1200);
  });

  it("moves only the ACCEPTED quantity when goods are rejected", async () => {
    const grn = await createGoodsReceipt({
      tenantId: world.tenantId,
      supplierId,
      warehouseId: world.warehouseId,
      receivedByMembershipId: world.adminUser.membershipId,
      lines: [
        {
          variantId: world.variantId,
          quantityReceived: new Prisma.Decimal(180),
          quantityRejected: new Prisma.Decimal(5),
          unitCost: 35000,
        },
      ],
    });

    // 180 received − 5 rejected = 175 into saleable stock, not 180.
    const s = await stockState(world.variantId);
    expect(s.cached).toBe(1175);
    expect(s.ledger).toBe(1175);

    // The rejected 5 are still recorded for the supplier debit note.
    const item = grn.items[0]!;
    expect(item.quantityReceived.toNumber()).toBe(180);
    expect(item.quantityRejected.toNumber()).toBe(5);
  });

  it("flags short supply against a PO but still accepts the goods", async () => {
    const po = await makePo(200);
    await transitionPurchaseOrder(world.tenantId, po.id, PurchaseOrderStatus.PENDING_APPROVAL, world.adminUser.membershipId);
    await transitionPurchaseOrder(world.tenantId, po.id, PurchaseOrderStatus.APPROVED, world.adminUser.membershipId);
    await transitionPurchaseOrder(world.tenantId, po.id, PurchaseOrderStatus.SENT_TO_SUPPLIER, world.adminUser.membershipId);

    const grn = await createGoodsReceipt({
      tenantId: world.tenantId,
      purchaseOrderId: po.id,
      supplierId,
      warehouseId: world.warehouseId,
      receivedByMembershipId: world.adminUser.membershipId,
      lines: [{ variantId: world.variantId, quantityReceived: new Prisma.Decimal(180), unitCost: 35000 }],
    });

    expect(grn.hasDiscrepancy).toBe(true);

    const reconciled = await prisma.purchaseOrder.findUniqueOrThrow({
      where: { id: po.id },
      include: { items: true },
    });
    expect(reconciled.status).toBe(PurchaseOrderStatus.PARTIALLY_RECEIVED);
    expect(reconciled.items[0]!.quantityReceived.toNumber()).toBe(180);
  });

  it("marks the PO fully RECEIVED when the whole quantity arrives", async () => {
    const po = await makePo(200);
    for (const s of [
      PurchaseOrderStatus.PENDING_APPROVAL,
      PurchaseOrderStatus.APPROVED,
      PurchaseOrderStatus.SENT_TO_SUPPLIER,
    ]) {
      await transitionPurchaseOrder(world.tenantId, po.id, s, world.adminUser.membershipId);
    }

    await createGoodsReceipt({
      tenantId: world.tenantId,
      purchaseOrderId: po.id,
      supplierId,
      warehouseId: world.warehouseId,
      receivedByMembershipId: world.adminUser.membershipId,
      lines: [{ variantId: world.variantId, quantityReceived: new Prisma.Decimal(200), unitCost: 35000 }],
    });

    const reconciled = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } });
    expect(reconciled.status).toBe(PurchaseOrderStatus.RECEIVED);
  });

  it("creates a batch carrying its own cost", async () => {
    await createGoodsReceipt({
      tenantId: world.tenantId,
      supplierId,
      warehouseId: world.warehouseId,
      receivedByMembershipId: world.adminUser.membershipId,
      lines: [
        {
          variantId: world.variantId,
          quantityReceived: new Prisma.Decimal(100),
          unitCost: 41000, // steel/cement prices move week to week
          batchNumber: "BATCH-JUL-01",
        },
      ],
    });

    const batch = await prisma.stockBatch.findFirstOrThrow({
      where: { variantId: world.variantId, batchNumber: "BATCH-JUL-01" },
    });
    expect(batch.costPrice).toBe(41000);
    expect(batch.remaining.toNumber()).toBe(100);
  });

  it("recomputes the moving-average cost after a receipt at a new price", async () => {
    await createGoodsReceipt({
      tenantId: world.tenantId,
      supplierId,
      warehouseId: world.warehouseId,
      receivedByMembershipId: world.adminUser.membershipId,
      lines: [
        {
          variantId: world.variantId,
          quantityReceived: new Prisma.Decimal(100),
          unitCost: 41000,
          batchNumber: "BATCH-A",
        },
      ],
    });

    const variant = await prisma.productVariant.findUniqueOrThrow({ where: { id: world.variantId } });
    // Only one batch exists, so the average is that batch's cost.
    expect(variant.costPrice).toBe(41000);
  });

  it("rejects an empty receipt", async () => {
    await expect(
      createGoodsReceipt({
        tenantId: world.tenantId,
        supplierId,
        warehouseId: world.warehouseId,
        receivedByMembershipId: world.adminUser.membershipId,
        lines: [],
      }),
    ).rejects.toThrow(/at least one line/i);
  });

  it("writes an audit entry", async () => {
    await createGoodsReceipt({
      tenantId: world.tenantId,
      supplierId,
      warehouseId: world.warehouseId,
      receivedByMembershipId: world.adminUser.membershipId,
      lines: [{ variantId: world.variantId, quantityReceived: new Prisma.Decimal(10), unitCost: 35000 }],
    });

    const audit = await prisma.auditLog.findMany({ where: { action: "goods_receipt.created" } });
    expect(audit).toHaveLength(1);
  });
});
