import { Prisma, StockMovementType } from "@prisma/client";
import type { PrismaTx } from "@/lib/prisma";
import { ConcurrencyError, InsufficientStockError, NotFoundError } from "@/lib/errors";
import { logger } from "@/lib/logger";

/**
 * Stock service — the transactional heart of the system.
 *
 * Two invariants hold at all times:
 *
 *   1. SUM(stock_movements.quantity) == stock_items.quantity
 *      for every (variant, warehouse). The movements table is the truth;
 *      `stock_items` is a cache that can be rebuilt by replaying it.
 *
 *   2. reserved <= quantity
 *      Enforced by a CHECK constraint as well as by this code, because this is
 *      the constraint that stops overselling and it must survive a code path
 *      nobody remembered.
 *
 * Every method here takes a transaction client. None of them opens its own —
 * reserving stock is never the whole unit of work, it is always part of placing
 * an order, and a reservation that commits while the order rolls back is worse
 * than either failing.
 */

export interface StockLine {
  variantId: string;
  warehouseId: string;
  quantity: Prisma.Decimal;
}

interface LockedStockRow {
  id: string;
  variant_id: string;
  warehouse_id: string;
  quantity: Prisma.Decimal;
  reserved: Prisma.Decimal;
  version: number;
}

/**
 * Lock the given stock rows FOR UPDATE, ordered by id.
 *
 * The ordering is the entire point. Two concurrent orders containing the same
 * two SKUs in opposite sequence will deadlock if each locks in its own order;
 * locking in a globally consistent order (by primary key) means one simply
 * waits for the other. This is the classic bank-transfer deadlock and it
 * absolutely happens in a shop where cement and TMT bars appear together in
 * most baskets.
 *
 * Prisma has no first-class FOR UPDATE, so this is parameterised raw SQL.
 */
async function lockStockRows(
  tx: PrismaTx,
  tenantId: string,
  keys: Array<{ variantId: string; warehouseId: string }>,
): Promise<Map<string, LockedStockRow>> {
  if (keys.length === 0) return new Map();

  const variantIds = [...new Set(keys.map((k) => k.variantId))];
  const warehouseIds = [...new Set(keys.map((k) => k.warehouseId))];

  // Identifiers are double-quoted because Prisma maps table names to snake_case
  // (@@map) but leaves column names camelCase. Unquoted `variantId` would be
  // folded to `variantid` by Postgres and fail to resolve.
  const rows = await tx.$queryRaw<LockedStockRow[]>`
    SELECT id, "variantId" AS variant_id, "warehouseId" AS warehouse_id,
           quantity, reserved, version
    FROM stock_items
    WHERE "tenantId" = ${tenantId}::uuid
      AND "variantId" = ANY(${variantIds}::uuid[])
      AND "warehouseId" = ANY(${warehouseIds}::uuid[])
    ORDER BY id
    FOR UPDATE
  `;

  return new Map(rows.map((r) => [`${r.variant_id}:${r.warehouse_id}`, r]));
}

const key = (variantId: string, warehouseId: string) => `${variantId}:${warehouseId}`;

/**
 * Reserve stock for an order that has not yet shipped.
 *
 * Reservation moves quantity from "available" to "promised" without changing
 * the physical count — the goods are still in the godown. Deduction happens at
 * dispatch. Conflating the two is the single most common overselling bug:
 * deduct-at-order-time means a cancelled order silently loses stock, while
 * deduct-at-dispatch without reservation means two customers are promised the
 * same last bag of cement.
 */
export async function reserveStock(
  tx: PrismaTx,
  tenantId: string,
  lines: StockLine[],
  reference: { type: string; id: string },
  membershipId?: string,
): Promise<void> {
  if (lines.length === 0) return;

  const locked = await lockStockRows(tx, tenantId, lines);

  for (const line of lines) {
    const row = locked.get(key(line.variantId, line.warehouseId));
    if (!row) {
      throw new InsufficientStockError({
        variantId: line.variantId,
        requested: line.quantity.toString(),
        available: "0",
      });
    }

    const available = row.quantity.minus(row.reserved);
    if (available.lessThan(line.quantity)) {
      throw new InsufficientStockError({
        variantId: line.variantId,
        requested: line.quantity.toString(),
        available: available.toString(),
      });
    }

    // Optimistic version check on top of the pessimistic row lock. Belt and
    // braces: the lock protects concurrent transactions, the version guard
    // catches a stale read that leaked in from outside this transaction.
    const updated = await tx.stockItem.updateMany({
      where: { id: row.id, version: row.version },
      data: { reserved: { increment: line.quantity }, version: { increment: 1 } },
    });

    if (updated.count !== 1) throw new ConcurrencyError();

    await tx.stockMovement.create({
      data: {
        tenantId,
        variantId: line.variantId,
        warehouseId: line.warehouseId,
        type: StockMovementType.RESERVATION,
        // Reservations do not change the physical balance, so the signed
        // quantity is 0 and the ledger invariant still holds. The row exists
        // for the audit trail: who promised what, and when.
        quantity: new Prisma.Decimal(0),
        balanceAfter: row.quantity,
        referenceType: reference.type,
        referenceId: reference.id,
        notes: `Reserved ${line.quantity.toString()}`,
        performedByMembershipId: membershipId ?? null,
      },
    });
  }
}

/**
 * Release a reservation — order cancelled, payment timed out, or the goods have
 * just been dispatched (in which case deductStock is called immediately after).
 */
export async function releaseReservation(
  tx: PrismaTx,
  tenantId: string,
  lines: StockLine[],
  reference: { type: string; id: string },
  membershipId?: string,
): Promise<void> {
  if (lines.length === 0) return;

  const locked = await lockStockRows(tx, tenantId, lines);

  for (const line of lines) {
    const row = locked.get(key(line.variantId, line.warehouseId));
    if (!row) continue; // nothing reserved; releasing is idempotent by design

    // Clamp rather than trusting the caller. A double-release must not drive
    // `reserved` negative — that would permanently inflate available stock.
    const release = Prisma.Decimal.min(row.reserved, line.quantity);
    if (release.lessThanOrEqualTo(0)) continue;

    const updated = await tx.stockItem.updateMany({
      where: { id: row.id, version: row.version },
      data: { reserved: { decrement: release }, version: { increment: 1 } },
    });
    if (updated.count !== 1) throw new ConcurrencyError();

    await tx.stockMovement.create({
      data: {
        tenantId,
        variantId: line.variantId,
        warehouseId: line.warehouseId,
        type: StockMovementType.RESERVATION_RELEASE,
        quantity: new Prisma.Decimal(0),
        balanceAfter: row.quantity,
        referenceType: reference.type,
        referenceId: reference.id,
        notes: `Released ${release.toString()}`,
        performedByMembershipId: membershipId ?? null,
      },
    });
  }
}

/**
 * Physically remove stock — called at dispatch, after the reservation is
 * released. Consumes batches FIFO and records the cost of the batch actually
 * consumed, which is what makes per-batch margin reporting real rather than an
 * average that hides which cement purchase actually made money.
 */
export async function deductStock(
  tx: PrismaTx,
  tenantId: string,
  lines: StockLine[],
  reference: { type: string; id: string },
  membershipId?: string,
): Promise<Array<{ variantId: string; consumedCost: number }>> {
  const locked = await lockStockRows(tx, tenantId, lines);
  const costs: Array<{ variantId: string; consumedCost: number }> = [];

  for (const line of lines) {
    const row = locked.get(key(line.variantId, line.warehouseId));
    if (!row) {
      throw new InsufficientStockError({
        variantId: line.variantId,
        requested: line.quantity.toString(),
        available: "0",
      });
    }
    if (row.quantity.lessThan(line.quantity)) {
      throw new InsufficientStockError({
        variantId: line.variantId,
        requested: line.quantity.toString(),
        available: row.quantity.toString(),
      });
    }

    const balanceAfter = row.quantity.minus(line.quantity);

    const updated = await tx.stockItem.updateMany({
      where: { id: row.id, version: row.version },
      data: { quantity: { decrement: line.quantity }, version: { increment: 1 } },
    });
    if (updated.count !== 1) throw new ConcurrencyError();

    const { consumedCost, batchId } = await consumeBatchesFifo(
      tx, tenantId, line.variantId, line.warehouseId, line.quantity,
    );

    await tx.stockMovement.create({
      data: {
        tenantId,
        variantId: line.variantId,
        warehouseId: line.warehouseId,
        batchId,
        type: StockMovementType.SALE_OUT,
        quantity: line.quantity.negated(),
        balanceAfter,
        unitCost: line.quantity.isZero()
          ? 0
          : Math.round(consumedCost / line.quantity.toNumber()),
        referenceType: reference.type,
        referenceId: reference.id,
        performedByMembershipId: membershipId ?? null,
      },
    });

    costs.push({ variantId: line.variantId, consumedCost });
  }

  return costs;
}

/**
 * FIFO batch consumption. Returns total cost of the goods consumed and the
 * batch id to attribute the movement to (the first batch touched, when a single
 * line spans several batches).
 *
 * Batch tracking is opt-in per the Phase 1 decision, so a variant with no
 * batches is normal — we fall back to the variant's moving-average cost.
 */
async function consumeBatchesFifo(
  tx: PrismaTx,
  tenantId: string,
  variantId: string,
  warehouseId: string,
  quantity: Prisma.Decimal,
): Promise<{ consumedCost: number; batchId: string | null }> {
  const batches = await tx.stockBatch.findMany({
    where: { tenantId, variantId, warehouseId, remaining: { gt: 0 } },
    orderBy: [{ createdAt: "asc" }],
  });

  if (batches.length === 0) {
    const variant = await tx.productVariant.findFirst({
      where: { id: variantId, tenantId },
      select: { costPrice: true },
    });
    return {
      consumedCost: Math.round((variant?.costPrice ?? 0) * quantity.toNumber()),
      batchId: null,
    };
  }

  let remaining = quantity;
  let consumedCost = 0;
  let firstBatchId: string | null = null;

  for (const batch of batches) {
    if (remaining.lessThanOrEqualTo(0)) break;
    const take = Prisma.Decimal.min(batch.remaining, remaining);

    await tx.stockBatch.update({
      where: { id: batch.id },
      data: { remaining: { decrement: take } },
    });

    consumedCost += Math.round(batch.costPrice * take.toNumber());
    remaining = remaining.minus(take);
    firstBatchId ??= batch.id;
  }

  // Physical stock allowed the deduction but batches did not cover it — the
  // batch ledger has drifted from the item cache. Do not fail the dispatch
  // (the goods are real and going out); flag it loudly for reconciliation.
  if (remaining.greaterThan(0)) {
    logger.warn(
      { tenantId, variantId, warehouseId, shortfall: remaining.toString() },
      "batch coverage shortfall — stock_batches out of sync with stock_items",
    );
  }

  return { consumedCost, batchId: firstBatchId };
}

/**
 * Add stock — goods receipt, customer return, or opening balance.
 * Creates the stock row on first sight rather than requiring a separate setup
 * step, and recomputes the variant's moving-average cost.
 */
export async function addStock(
  tx: PrismaTx,
  tenantId: string,
  input: {
    variantId: string;
    warehouseId: string;
    quantity: Prisma.Decimal;
    unitCost: number;
    type: StockMovementType;
    batchNumber?: string;
    expiresAt?: Date;
    supplierId?: string;
    reference: { type: string; id: string };
    membershipId?: string;
  },
): Promise<void> {
  const existing = await tx.stockItem.findFirst({
    where: { tenantId, variantId: input.variantId, warehouseId: input.warehouseId },
    select: { id: true, quantity: true, version: true },
  });

  let balanceAfter: Prisma.Decimal;

  if (!existing) {
    const created = await tx.stockItem.create({
      data: {
        tenantId,
        variantId: input.variantId,
        warehouseId: input.warehouseId,
        quantity: input.quantity,
      },
      select: { quantity: true },
    });
    balanceAfter = created.quantity;
  } else {
    const updated = await tx.stockItem.updateMany({
      where: { id: existing.id, version: existing.version },
      data: { quantity: { increment: input.quantity }, version: { increment: 1 } },
    });
    if (updated.count !== 1) throw new ConcurrencyError();
    balanceAfter = existing.quantity.plus(input.quantity);
  }

  let batchId: string | null = null;
  if (input.batchNumber) {
    const batch = await tx.stockBatch.upsert({
      where: {
        tenantId_variantId_warehouseId_batchNumber: {
          tenantId,
          variantId: input.variantId,
          warehouseId: input.warehouseId,
          batchNumber: input.batchNumber,
        },
      },
      create: {
        tenantId,
        variantId: input.variantId,
        warehouseId: input.warehouseId,
        batchNumber: input.batchNumber,
        costPrice: input.unitCost,
        quantity: input.quantity,
        remaining: input.quantity,
        expiresAt: input.expiresAt ?? null,
        supplierId: input.supplierId ?? null,
      },
      update: {
        quantity: { increment: input.quantity },
        remaining: { increment: input.quantity },
      },
      select: { id: true },
    });
    batchId = batch.id;
  }

  await tx.stockMovement.create({
    data: {
      tenantId,
      variantId: input.variantId,
      warehouseId: input.warehouseId,
      batchId,
      type: input.type,
      quantity: input.quantity,
      balanceAfter,
      unitCost: input.unitCost,
      referenceType: input.reference.type,
      referenceId: input.reference.id,
      performedByMembershipId: input.membershipId ?? null,
    },
  });

  await updateMovingAverageCost(tx, tenantId, input.variantId);
}

/**
 * Recompute the variant's moving-average cost from remaining batch stock.
 *
 * This is the number used for margin when a line has no batch attribution, so
 * it is recomputed on every receipt rather than being set once at product
 * creation and quietly going stale as steel prices move week to week.
 */
async function updateMovingAverageCost(
  tx: PrismaTx,
  tenantId: string,
  variantId: string,
): Promise<void> {
  const batches = await tx.stockBatch.findMany({
    where: { tenantId, variantId, remaining: { gt: 0 } },
    select: { costPrice: true, remaining: true },
  });

  if (batches.length === 0) return;

  let totalQty = new Prisma.Decimal(0);
  let totalValue = new Prisma.Decimal(0);
  for (const b of batches) {
    totalQty = totalQty.plus(b.remaining);
    totalValue = totalValue.plus(b.remaining.mul(b.costPrice));
  }
  if (totalQty.isZero()) return;

  await tx.productVariant.update({
    where: { id: variantId },
    data: { costPrice: totalValue.div(totalQty).toDecimalPlaces(0).toNumber() },
  });
}

/**
 * Available = quantity − reserved, summed across warehouses.
 * Computed, never stored: a stored `available` column is stale the instant a
 * concurrent reservation commits.
 */
export async function getAvailableQuantity(
  tx: PrismaTx,
  tenantId: string,
  variantId: string,
  warehouseId?: string,
): Promise<Prisma.Decimal> {
  const rows = await tx.stockItem.findMany({
    where: { tenantId, variantId, ...(warehouseId ? { warehouseId } : {}) },
    select: { quantity: true, reserved: true },
  });
  return rows.reduce(
    (acc, r) => acc.plus(r.quantity.minus(r.reserved)),
    new Prisma.Decimal(0),
  );
}

/**
 * Pick the warehouse to fulfil from: the one with enough available stock,
 * preferring the tenant's default. Returns null when no single warehouse can
 * cover the line (split fulfilment is a Phase 5 concern).
 */
export async function resolveFulfillmentWarehouse(
  tx: PrismaTx,
  tenantId: string,
  variantId: string,
  quantity: Prisma.Decimal,
): Promise<string | null> {
  const rows = await tx.stockItem.findMany({
    where: { tenantId, variantId },
    select: { warehouseId: true, quantity: true, reserved: true, warehouse: { select: { isDefault: true, isActive: true } } },
  });

  const candidates = rows
    .filter((r) => r.warehouse.isActive && r.quantity.minus(r.reserved).greaterThanOrEqualTo(quantity))
    .sort((a, b) => Number(b.warehouse.isDefault) - Number(a.warehouse.isDefault));

  return candidates[0]?.warehouseId ?? null;
}

/**
 * Reconciliation: replay the movement ledger and compare against the cache.
 * Run nightly; a non-empty result is a bug, not a warning.
 */
export async function reconcileStock(
  tx: PrismaTx,
  tenantId: string,
): Promise<Array<{ variantId: string; warehouseId: string; cached: string; ledger: string }>> {
  return tx.$queryRaw`
    SELECT si."variantId"   AS "variantId",
           si."warehouseId" AS "warehouseId",
           si.quantity::text AS "cached",
           COALESCE(SUM(sm.quantity), 0)::text AS "ledger"
    FROM stock_items si
    LEFT JOIN stock_movements sm
      ON sm."variantId"   = si."variantId"
     AND sm."warehouseId" = si."warehouseId"
     AND sm."tenantId"    = si."tenantId"
    WHERE si."tenantId" = ${tenantId}::uuid
    GROUP BY si."variantId", si."warehouseId", si.quantity
    HAVING si.quantity <> COALESCE(SUM(sm.quantity), 0)
  `;
}

export async function assertVariantExists(
  tx: PrismaTx,
  tenantId: string,
  variantId: string,
): Promise<void> {
  const found = await tx.productVariant.findFirst({
    where: { id: variantId, tenantId, deletedAt: null },
    select: { id: true },
  });
  if (!found) throw new NotFoundError("Product variant");
}
