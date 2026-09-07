import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { OrderStatus, PaymentMethod, Prisma } from "@prisma/client";
import {
  cancelOrder,
  confirmOrder,
  createOrder,
  dispatchOrder,
  packOrder,
} from "@/modules/order/order.service";
import { CreditLimitExceededError, InsufficientStockError, InvalidStateTransitionError } from "@/lib/errors";
import { ensureTestDatabase, prisma, resetDatabase, seedWorld, stockState, type TestWorld } from "../helpers/db";

/**
 * The order lifecycle, end to end, against a real database.
 *
 * These are the assertions that matter most in the whole system: they cover
 * money, stock and the ledger invariant simultaneously. Everything here was
 * previously verified by hand with curl; this file is that verification made
 * repeatable.
 */

let world: TestWorld;

beforeAll(() => {
  ensureTestDatabase();
});

afterAll(async () => {
  await prisma.$disconnect();
});

beforeEach(async () => {
  await resetDatabase();
  world = await seedWorld();
});

function line(variantId: string, quantity: number) {
  return [{ variantId, quantity: new Prisma.Decimal(quantity) }];
}

describe("createOrder", () => {
  it("prices, taxes and reserves in one transaction", async () => {
    const order = await createOrder({
      tenantId: world.tenantId,
      membershipId: world.customerUser.membershipId,
      lines: line(world.variantId, 10),
      shippingAddressId: world.addressId,
      paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
    });

    // 10 bags × ₹395.00 = ₹3,950.00
    expect(order.subtotal).toBe(395000);
    expect(order.taxableAmount).toBe(395000);

    // Seller 08, buyer 08 → intra-state → CGST + SGST, no IGST.
    expect(order.cgstAmount).toBe(35550);
    expect(order.sgstAmount).toBe(35550);
    expect(order.igstAmount).toBe(0);
    expect(order.totalAmount).toBe(466100);
    expect(order.status).toBe(OrderStatus.PENDING);
  });

  it("reserves stock without changing the physical count", async () => {
    await createOrder({
      tenantId: world.tenantId,
      membershipId: world.customerUser.membershipId,
      lines: line(world.variantId, 10),
      shippingAddressId: world.addressId,
      paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
    });

    const stock = await stockState(world.variantId);
    expect(stock.cached).toBe(1000); // goods are still in the godown
    expect(stock.reserved).toBe(10); // but promised
    expect(stock.ledger).toBe(1000); // invariant holds
  });

  it("snapshots product details onto the line so the invoice never mutates", async () => {
    const order = await createOrder({
      tenantId: world.tenantId,
      membershipId: world.customerUser.membershipId,
      lines: line(world.variantId, 2),
      shippingAddressId: world.addressId,
      paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
    });

    // Rename the product after the order exists.
    await prisma.product.update({
      where: { id: world.productId },
      data: { name: "Renamed After The Fact" },
    });

    const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId: order.id } });
    expect(item.productName).toBe("UltraTech PPC Cement");
    expect(item.sku).toBe("CEM-UT-PPC-50");
    expect(item.hsnCode).toBe("25232930");
  });

  it("allocates a gapless order number per financial year", async () => {
    const a = await createOrder({
      tenantId: world.tenantId,
      membershipId: world.customerUser.membershipId,
      lines: line(world.variantId, 1),
      shippingAddressId: world.addressId,
      paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
    });
    const b = await createOrder({
      tenantId: world.tenantId,
      membershipId: world.customerUser.membershipId,
      lines: line(world.variantId, 1),
      shippingAddressId: world.addressId,
      paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
    });

    expect(a.orderNumber).toMatch(/^ORD\/\d{4}-\d{2}\/00001$/);
    expect(b.orderNumber).toMatch(/^ORD\/\d{4}-\d{2}\/00002$/);
  });

  it("rejects an order larger than available stock", async () => {
    await expect(
      createOrder({
        tenantId: world.tenantId,
        membershipId: world.customerUser.membershipId,
        lines: line(world.variantId, 5000),
        shippingAddressId: world.addressId,
        paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
      }),
    ).rejects.toThrow();

    // The failed order must leave nothing behind.
    const stock = await stockState(world.variantId);
    expect(stock.reserved).toBe(0);
    expect(await prisma.order.count()).toBe(0);
  });

  it("rejects an empty order", async () => {
    await expect(
      createOrder({
        tenantId: world.tenantId,
        membershipId: world.customerUser.membershipId,
        lines: [],
        shippingAddressId: world.addressId,
        paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
      }),
    ).rejects.toThrow(/at least one line/i);
  });
});

describe("inter-state supply", () => {
  it("charges IGST when the delivery address is in another state", async () => {
    // Move the customer's address to Maharashtra; the seller stays in Rajasthan.
    await prisma.address.update({
      where: { id: world.addressId },
      data: { stateCode: "27", state: "Maharashtra", city: "Pune" },
    });

    const order = await createOrder({
      tenantId: world.tenantId,
      membershipId: world.customerUser.membershipId,
      lines: line(world.variantId, 10),
      shippingAddressId: world.addressId,
      paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
    });

    expect(order.igstAmount).toBe(71100);
    expect(order.cgstAmount).toBe(0);
    expect(order.sgstAmount).toBe(0);
    expect(order.totalAmount).toBe(466100); // same total, different split
  });
});

describe("credit orders", () => {
  it("blocks an order that exceeds the credit limit", async () => {
    await prisma.customerProfile.updateMany({
      where: { membershipId: world.customerUser.membershipId },
      data: { creditLimit: 100000, creditDays: 30 },
    });

    await expect(
      createOrder({
        tenantId: world.tenantId,
        membershipId: world.customerUser.membershipId,
        lines: line(world.variantId, 10), // ₹4,661 > ₹1,000 limit
        shippingAddressId: world.addressId,
        paymentMethod: PaymentMethod.CREDIT,
      }),
    ).rejects.toThrow(CreditLimitExceededError);
  });

  it("appends to the ledger and updates the cached balance when within limit", async () => {
    await prisma.customerProfile.updateMany({
      where: { membershipId: world.customerUser.membershipId },
      data: { creditLimit: 10000000, creditDays: 30 },
    });

    const order = await createOrder({
      tenantId: world.tenantId,
      membershipId: world.customerUser.membershipId,
      lines: line(world.variantId, 10),
      shippingAddressId: world.addressId,
      paymentMethod: PaymentMethod.CREDIT,
    });

    const profile = await prisma.customerProfile.findFirstOrThrow({
      where: { membershipId: world.customerUser.membershipId },
    });
    expect(profile.outstandingAmount).toBe(order.totalAmount);

    const entries = await prisma.creditLedgerEntry.findMany({
      where: { customerProfileId: profile.id },
    });
    expect(entries).toHaveLength(1);
    expect(entries[0]!.amount).toBe(order.totalAmount);
    expect(entries[0]!.balanceAfter).toBe(order.totalAmount);
  });

  it("reverses the ledger entry when a credit order is cancelled", async () => {
    await prisma.customerProfile.updateMany({
      where: { membershipId: world.customerUser.membershipId },
      data: { creditLimit: 10000000, creditDays: 30 },
    });

    const order = await createOrder({
      tenantId: world.tenantId,
      membershipId: world.customerUser.membershipId,
      lines: line(world.variantId, 10),
      shippingAddressId: world.addressId,
      paymentMethod: PaymentMethod.CREDIT,
    });

    await cancelOrder(world.tenantId, order.id, "changed mind");

    const profile = await prisma.customerProfile.findFirstOrThrow({
      where: { membershipId: world.customerUser.membershipId },
    });
    expect(profile.outstandingAmount).toBe(0);
    expect(await prisma.creditLedgerEntry.count()).toBe(2); // invoice + credit note
  });
});

describe("full lifecycle", () => {
  it("moves stock only at dispatch and keeps the ledger invariant at every step", async () => {
    const order = await createOrder({
      tenantId: world.tenantId,
      membershipId: world.customerUser.membershipId,
      lines: line(world.variantId, 10),
      shippingAddressId: world.addressId,
      paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
    });

    let s = await stockState(world.variantId);
    expect([s.cached, s.reserved, s.ledger]).toEqual([1000, 10, 1000]);

    await confirmOrder(world.tenantId, order.id);
    s = await stockState(world.variantId);
    expect([s.cached, s.reserved, s.ledger]).toEqual([1000, 10, 1000]);

    await packOrder(world.tenantId, order.id);
    s = await stockState(world.variantId);
    expect([s.cached, s.reserved, s.ledger]).toEqual([1000, 10, 1000]);

    await dispatchOrder(world.tenantId, order.id);
    s = await stockState(world.variantId);
    // Reservation released AND physical stock deducted, in one transaction.
    expect([s.cached, s.reserved, s.ledger]).toEqual([990, 0, 990]);
  });

  it("raises a tax invoice on confirmation", async () => {
    const order = await createOrder({
      tenantId: world.tenantId,
      membershipId: world.customerUser.membershipId,
      lines: line(world.variantId, 10),
      shippingAddressId: world.addressId,
      paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
    });

    const { invoice } = await confirmOrder(world.tenantId, order.id);

    expect(invoice.invoiceNumber).toMatch(/^INV\/\d{4}-\d{2}\/00001$/);
    expect(invoice.isInterState).toBe(false);
    expect(invoice.placeOfSupplyStateCode).toBe("08");
    expect(invoice.totalAmount).toBe(466100);
    expect(invoice.amountInWords).toContain("Rupees Only");
  });

  it("does not burn a second invoice number on a repeated confirm", async () => {
    const order = await createOrder({
      tenantId: world.tenantId,
      membershipId: world.customerUser.membershipId,
      lines: line(world.variantId, 1),
      shippingAddressId: world.addressId,
      paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
    });

    await confirmOrder(world.tenantId, order.id);
    await expect(confirmOrder(world.tenantId, order.id)).rejects.toThrow(InvalidStateTransitionError);

    expect(await prisma.invoice.count()).toBe(1);
  });

  it("captures the batch cost at dispatch for margin reporting", async () => {
    const order = await createOrder({
      tenantId: world.tenantId,
      membershipId: world.customerUser.membershipId,
      lines: line(world.variantId, 10),
      shippingAddressId: world.addressId,
      paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
    });

    await confirmOrder(world.tenantId, order.id);
    await packOrder(world.tenantId, order.id);
    await dispatchOrder(world.tenantId, order.id);

    const item = await prisma.orderItem.findFirstOrThrow({ where: { orderId: order.id } });
    expect(item.costPriceAtSale).toBe(35000);
    expect(item.quantityShipped.toNumber()).toBe(10);
  });

  it("records every transition with an audit entry", async () => {
    const order = await createOrder({
      tenantId: world.tenantId,
      membershipId: world.customerUser.membershipId,
      lines: line(world.variantId, 1),
      shippingAddressId: world.addressId,
      paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
    });

    await confirmOrder(world.tenantId, order.id);
    await packOrder(world.tenantId, order.id);
    await dispatchOrder(world.tenantId, order.id);

    const history = await prisma.orderStatusHistory.findMany({
      where: { orderId: order.id },
      orderBy: { createdAt: "asc" },
    });
    expect(history.map((h) => h.toStatus)).toEqual([
      OrderStatus.PENDING,
      OrderStatus.CONFIRMED,
      OrderStatus.PACKED,
      OrderStatus.DISPATCHED,
    ]);

    const actions = await prisma.auditLog.findMany({ orderBy: { createdAt: "asc" } });
    expect(actions.map((a) => a.action)).toEqual([
      "order.created",
      "order.confirmed",
      "order.packed",
      "order.dispatched",
    ]);
  });
});

describe("cancellation", () => {
  it("releases the reservation and leaves physical stock untouched", async () => {
    const order = await createOrder({
      tenantId: world.tenantId,
      membershipId: world.customerUser.membershipId,
      lines: line(world.variantId, 10),
      shippingAddressId: world.addressId,
      paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
    });

    await cancelOrder(world.tenantId, order.id, "customer changed their mind");

    const s = await stockState(world.variantId);
    expect([s.cached, s.reserved, s.ledger]).toEqual([1000, 0, 1000]);
  });

  it("refuses to cancel a dispatched order", async () => {
    const order = await createOrder({
      tenantId: world.tenantId,
      membershipId: world.customerUser.membershipId,
      lines: line(world.variantId, 1),
      shippingAddressId: world.addressId,
      paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
    });

    await confirmOrder(world.tenantId, order.id);
    await packOrder(world.tenantId, order.id);
    await dispatchOrder(world.tenantId, order.id);

    await expect(cancelOrder(world.tenantId, order.id, "too late")).rejects.toThrow(
      InvalidStateTransitionError,
    );
  });
});

describe("concurrency", () => {
  /**
   * The oversell test.
   *
   * Ten simultaneous orders for 150 bags against 1000 in stock: at most six can
   * succeed. Without row locking and the version guard, all ten would read
   * "1000 available" and reserve 1500.
   */
  it("never reserves more stock than exists under concurrent orders", async () => {
    const attempts = Array.from({ length: 10 }, () =>
      createOrder({
        tenantId: world.tenantId,
        membershipId: world.customerUser.membershipId,
        lines: line(world.variantId, 150),
        shippingAddressId: world.addressId,
        paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
      }).then(
        () => "ok" as const,
        () => "failed" as const,
      ),
    );

    const results = await Promise.all(attempts);
    const succeeded = results.filter((r) => r === "ok").length;

    expect(succeeded).toBeGreaterThan(0);
    expect(succeeded).toBeLessThanOrEqual(6); // 6 × 150 = 900 ≤ 1000

    const s = await stockState(world.variantId);
    expect(s.reserved).toBe(succeeded * 150);
    expect(s.reserved).toBeLessThanOrEqual(s.cached);
    expect(s.ledger).toBe(1000);
  });
});
