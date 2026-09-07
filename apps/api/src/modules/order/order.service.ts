import {
  CreditEntryType,
  InvoiceType,
  OrderChannel,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  StockMovementType,
} from "@prisma/client";
import { withTenantTransaction, type PrismaTx } from "@/lib/prisma";
import {
  BadRequestError,
  CreditLimitExceededError,
  InvalidStateTransitionError,
  NotFoundError,
} from "@/lib/errors";
import { amountInWords, multiplyPaise, roundOffToRupee, type Paise } from "@/lib/money";
import { logger } from "@/lib/logger";
import {
  computeLineTax,
  resolveUnitPrice,
  stateCodeFromGstin,
  sumTaxBreakups,
  type TaxBreakup,
} from "@/modules/pricing/pricing.service";
import {
  deductStock,
  releaseReservation,
  reserveStock,
  resolveFulfillmentWarehouse,
  type StockLine,
} from "@/modules/inventory/stock.service";
import { financialYear, nextDocumentNumber } from "@/modules/invoice/number-sequence.service";
import { writeAuditLog } from "@/shared/audit";

/**
 * Order service.
 *
 * This is the only place that composes pricing, tax, stock and credit. It is
 * deliberately the one "fat" service in the codebase: placing an order is
 * genuinely a single atomic business operation, and splitting it across four
 * services would just move the transaction boundary somewhere less obvious.
 *
 * Everything runs inside one transaction. Partial success — stock reserved but
 * no order row, or an order with no reservation — is worse than outright
 * failure, because it is invisible until someone counts the godown.
 */

/* ── State machine ──────────────────────────────────────────────────────────
   Declared as data, not as scattered `if` statements. Adding a status means
   editing this table, and an illegal transition is rejected by the service
   rather than merely hidden by the UI. */

const ALLOWED_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  [OrderStatus.DRAFT]: [OrderStatus.PENDING, OrderStatus.CANCELLED],
  [OrderStatus.PENDING]: [OrderStatus.CONFIRMED, OrderStatus.CANCELLED],
  [OrderStatus.CONFIRMED]: [OrderStatus.PACKED, OrderStatus.CANCELLED],
  [OrderStatus.PACKED]: [OrderStatus.DISPATCHED, OrderStatus.CANCELLED],
  [OrderStatus.DISPATCHED]: [OrderStatus.DELIVERED],
  [OrderStatus.DELIVERED]: [OrderStatus.RETURN_REQUESTED],
  [OrderStatus.RETURN_REQUESTED]: [OrderStatus.RETURNED, OrderStatus.DELIVERED],
  [OrderStatus.RETURNED]: [OrderStatus.REFUNDED],
  [OrderStatus.CANCELLED]: [],
  [OrderStatus.REFUNDED]: [],
};

export function assertTransition(from: OrderStatus, to: OrderStatus): void {
  if (!ALLOWED_TRANSITIONS[from].includes(to)) {
    throw new InvalidStateTransitionError({ entity: "order", from, to });
  }
}

/** Statuses at which stock is reserved but not yet physically deducted. */
const RESERVED_STATUSES: readonly OrderStatus[] = [
  OrderStatus.PENDING, OrderStatus.CONFIRMED, OrderStatus.PACKED,
];

/* ── Create ─────────────────────────────────────────────────────────────── */

export interface CreateOrderLine {
  variantId: string;
  quantity: Prisma.Decimal;
  warehouseId?: string;
}

export interface CreateOrderInput {
  tenantId: string;
  membershipId: string;
  lines: CreateOrderLine[];
  shippingAddressId: string;
  billingAddressId?: string;
  paymentMethod: PaymentMethod;
  channel?: OrderChannel;
  customerNotes?: string;
  quotationId?: string;
  createdByMembershipId?: string;
}

export async function createOrder(input: CreateOrderInput) {
  if (input.lines.length === 0) {
    throw new BadRequestError("An order must contain at least one line");
  }

  return withTenantTransaction(input.tenantId, async (tx) => {
    const tenant = await loadTenantContext(tx, input.tenantId);
    const customer = await loadCustomerContext(tx, input.tenantId, input.membershipId);

    const shipping = await tx.address.findFirst({
      where: { id: input.shippingAddressId, tenantId: input.tenantId, deletedAt: null },
    });
    if (!shipping) throw new NotFoundError("Shipping address");

    const billing = input.billingAddressId
      ? await tx.address.findFirst({
          where: { id: input.billingAddressId, tenantId: input.tenantId, deletedAt: null },
        })
      : shipping;
    if (!billing) throw new NotFoundError("Billing address");

    // A buyer's GSTIN is authoritative for place of supply and overrides the
    // shipping address — the statutory rule, and a common source of wrong
    // CGST/SGST vs IGST splits when implemented the other way round.
    const placeOfSupply =
      stateCodeFromGstin(customer?.gstin) ?? shipping.stateCode;

    const priced = await priceLines(tx, {
      tenantId: input.tenantId,
      lines: input.lines,
      priceTierId: customer?.priceTierId ?? null,
      sellerStateCode: tenant.stateCode,
      placeOfSupplyStateCode: placeOfSupply,
      buyerTreatment: tenant.gstTreatment,
    });

    const subtotal = priced.reduce((s, l) => s + l.listTotal, 0);
    const discountAmount = priced.reduce((s, l) => s + l.discountAmount, 0);
    const tax = sumTaxBreakups(priced.map((l) => l.tax));
    const shippingAmount = await computeShippingCharge(tx, input.tenantId, tax.taxableAmount);

    const preRounding = tax.taxableAmount + tax.totalTax + shippingAmount;
    const { rounded: totalAmount, roundOff } = roundOffToRupee(preRounding);

    if (input.paymentMethod === PaymentMethod.CREDIT) {
      assertCreditAvailable(customer, totalAmount);
    }

    const orderNumber = await nextDocumentNumber(tx, input.tenantId, "ORDER", {
      prefix: tenant.orderPrefix,
    });

    const order = await tx.order.create({
      data: {
        tenantId: input.tenantId,
        orderNumber,
        membershipId: input.membershipId,
        status: OrderStatus.PENDING,
        channel: input.channel ?? OrderChannel.STOREFRONT,
        paymentStatus: PaymentStatus.PENDING,
        paymentMethod: input.paymentMethod,
        billingAddressId: billing.id,
        shippingAddressId: shipping.id,
        // Addresses get edited; the invoice must keep showing where the goods
        // actually went, so both are frozen as JSON at order time.
        addressSnapshot: {
          billing: snapshotAddress(billing),
          shipping: snapshotAddress(shipping),
        } as Prisma.InputJsonValue,
        subtotal,
        discountAmount,
        taxableAmount: tax.taxableAmount,
        cgstAmount: tax.cgstAmount,
        sgstAmount: tax.sgstAmount,
        igstAmount: tax.igstAmount,
        cessAmount: tax.cessAmount,
        taxAmount: tax.totalTax,
        shippingAmount,
        roundOffAmount: roundOff,
        totalAmount,
        customerNotes: input.customerNotes ?? null,
        quotationId: input.quotationId ?? null,
        createdByMembershipId: input.createdByMembershipId ?? null,
        // Online orders hold stock only briefly; an unpaid cart must not sit on
        // the last bag of cement indefinitely. A scheduled job sweeps these.
        reservationExpiresAt:
          input.paymentMethod === PaymentMethod.ONLINE
            ? new Date(Date.now() + tenant.stockReservationMinutes * 60_000)
            : null,
        items: {
          create: priced.map((l) => ({
            variantId: l.variantId,
            warehouseId: l.warehouseId,
            productName: l.productName,
            variantName: l.variantName,
            sku: l.sku,
            hsnCode: l.hsnCode,
            unit: l.unit,
            imageUrl: l.imageUrl,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            mrp: l.mrp,
            discountAmount: l.discountAmount,
            taxPercent: l.taxPercent,
            cgstAmount: l.tax.cgstAmount,
            sgstAmount: l.tax.sgstAmount,
            igstAmount: l.tax.igstAmount,
            cessAmount: l.tax.cessAmount,
            taxAmount: l.tax.totalTax,
            totalAmount: l.tax.taxableAmount + l.tax.totalTax,
            costPriceAtSale: l.costPrice,
          })),
        },
      },
      include: { items: true },
    });

    await reserveStock(
      tx,
      input.tenantId,
      priced.map<StockLine>((l) => ({
        variantId: l.variantId,
        warehouseId: l.warehouseId,
        quantity: l.quantity,
      })),
      { type: "ORDER", id: order.id },
      input.createdByMembershipId,
    );

    await tx.orderStatusHistory.create({
      data: {
        orderId: order.id,
        fromStatus: null,
        toStatus: OrderStatus.PENDING,
        notes: "Order placed",
        changedByMembershipId: input.createdByMembershipId ?? input.membershipId,
      },
    });

    if (input.paymentMethod === PaymentMethod.CREDIT && customer) {
      await appendCreditEntry(tx, {
        tenantId: input.tenantId,
        customerProfileId: customer.id,
        orderId: order.id,
        type: CreditEntryType.INVOICE,
        amount: totalAmount,
        currentOutstanding: customer.outstandingAmount,
        dueDate: addDays(new Date(), customer.creditDays),
        description: `Order ${orderNumber}`,
      });
    }

    await writeAuditLog(tx, {
      tenantId: input.tenantId,
      membershipId: input.createdByMembershipId ?? input.membershipId,
      action: "order.created",
      entityType: "Order",
      entityId: order.id,
      after: { orderNumber, totalAmount, status: OrderStatus.PENDING },
    });

    logger.info(
      { tenantId: input.tenantId, orderId: order.id, orderNumber, totalAmount },
      "order created",
    );

    return order;
  });
}

/* ── Line pricing ───────────────────────────────────────────────────────── */

interface PricedLine {
  variantId: string;
  warehouseId: string;
  productName: string;
  variantName: string;
  sku: string;
  hsnCode: string | null;
  unit: PricedUnit;
  imageUrl: string | null;
  quantity: Prisma.Decimal;
  unitPrice: Paise;
  mrp: Paise;
  listTotal: Paise;
  discountAmount: Paise;
  taxPercent: Prisma.Decimal;
  costPrice: Paise;
  tax: TaxBreakup;
}

type PricedUnit = Awaited<ReturnType<typeof loadVariantForPricing>>["unit"];

async function loadVariantForPricing(tx: PrismaTx, tenantId: string, variantId: string) {
  const variant = await tx.productVariant.findFirst({
    where: { id: variantId, tenantId, deletedAt: null, isActive: true },
    select: {
      id: true, sku: true, name: true, unit: true, costPrice: true,
      minOrderQuantity: true, maxOrderQuantity: true,
      product: {
        select: {
          name: true, hsnCode: true,
          taxRate: { select: { ratePercent: true, cessPercent: true } },
          images: { where: { isPrimary: true }, take: 1, select: { url: true } },
        },
      },
      images: { where: { isPrimary: true }, take: 1, select: { url: true } },
    },
  });
  if (!variant) throw new NotFoundError("Product variant");
  return variant;
}

async function priceLines(
  tx: PrismaTx,
  ctx: {
    tenantId: string;
    lines: CreateOrderLine[];
    priceTierId: string | null;
    sellerStateCode: string;
    placeOfSupplyStateCode: string;
    buyerTreatment: Parameters<typeof computeLineTax>[0]["treatment"];
  },
): Promise<PricedLine[]> {
  const out: PricedLine[] = [];

  for (const line of ctx.lines) {
    if (line.quantity.lessThanOrEqualTo(0)) {
      throw new BadRequestError("Quantity must be greater than zero", { variantId: line.variantId });
    }

    const variant = await loadVariantForPricing(tx, ctx.tenantId, line.variantId);

    if (line.quantity.lessThan(variant.minOrderQuantity)) {
      throw new BadRequestError(
        `Minimum order quantity for ${variant.sku} is ${variant.minOrderQuantity.toString()}`,
        { variantId: variant.id },
      );
    }
    if (variant.maxOrderQuantity && line.quantity.greaterThan(variant.maxOrderQuantity)) {
      throw new BadRequestError(
        `Maximum order quantity for ${variant.sku} is ${variant.maxOrderQuantity.toString()}`,
        { variantId: variant.id },
      );
    }

    const warehouseId =
      line.warehouseId ??
      (await resolveFulfillmentWarehouse(tx, ctx.tenantId, variant.id, line.quantity));

    if (!warehouseId) {
      // Deliberately not an InsufficientStockError: no *single* warehouse can
      // cover it, which the client should surface differently from "we have
      // none at all". Split fulfilment is Phase 5.
      throw new BadRequestError(
        `No single warehouse can fulfil ${variant.sku} in the requested quantity`,
        { variantId: variant.id },
      );
    }

    const price = await resolveUnitPrice(tx, ctx.tenantId, variant.id, line.quantity, ctx.priceTierId);

    const lineTotal = multiplyPaise(price.unitPrice, line.quantity);
    const listTotal = multiplyPaise(price.listPrice, line.quantity);
    const ratePercent = variant.product.taxRate?.ratePercent ?? new Prisma.Decimal(0);

    const tax = computeLineTax({
      taxableAmount: lineTotal,
      ratePercent,
      cessPercent: variant.product.taxRate?.cessPercent ?? 0,
      sellerStateCode: ctx.sellerStateCode,
      placeOfSupplyStateCode: ctx.placeOfSupplyStateCode,
      treatment: ctx.buyerTreatment,
    });

    out.push({
      variantId: variant.id,
      warehouseId,
      productName: variant.product.name,
      variantName: variant.name,
      sku: variant.sku,
      hsnCode: variant.product.hsnCode,
      unit: variant.unit,
      imageUrl: variant.images[0]?.url ?? variant.product.images[0]?.url ?? null,
      quantity: line.quantity,
      unitPrice: price.unitPrice,
      mrp: price.mrp,
      listTotal,
      discountAmount: listTotal - lineTotal,
      taxPercent: new Prisma.Decimal(ratePercent),
      costPrice: variant.costPrice,
      tax,
    });
  }

  return out;
}

/* ── Transitions ────────────────────────────────────────────────────────── */

/**
 * Payment verified (or COD accepted). Confirms the order and raises the tax
 * invoice — the point at which the sale becomes a legal document.
 */
export async function confirmOrder(
  tenantId: string,
  orderId: string,
  actorMembershipId?: string,
) {
  return withTenantTransaction(tenantId, async (tx) => {
    const order = await tx.order.findFirst({
      where: { id: orderId, tenantId },
      include: { items: true },
    });
    if (!order) throw new NotFoundError("Order");

    assertTransition(order.status, OrderStatus.CONFIRMED);

    const updated = await tx.order.update({
      where: { id: order.id },
      data: {
        status: OrderStatus.CONFIRMED,
        confirmedAt: new Date(),
        reservationExpiresAt: null, // confirmed stock is no longer time-boxed
      },
    });

    await recordTransition(tx, order.id, order.status, OrderStatus.CONFIRMED, actorMembershipId);
    const invoice = await generateInvoice(tx, tenantId, order.id);

    await writeAuditLog(tx, {
      tenantId,
      membershipId: actorMembershipId,
      action: "order.confirmed",
      entityType: "Order",
      entityId: order.id,
      before: { status: order.status },
      after: { status: OrderStatus.CONFIRMED, invoiceNumber: invoice.invoiceNumber },
    });

    return { order: updated, invoice };
  });
}

/**
 * Warehouse has picked and packed the order. Stock stays reserved — the goods
 * are boxed but still physically in the godown, so deduction waits for dispatch.
 */
export async function packOrder(
  tenantId: string,
  orderId: string,
  actorMembershipId?: string,
) {
  return withTenantTransaction(tenantId, async (tx) => {
    const order = await tx.order.findFirst({ where: { id: orderId, tenantId } });
    if (!order) throw new NotFoundError("Order");

    assertTransition(order.status, OrderStatus.PACKED);

    const updated = await tx.order.update({
      where: { id: order.id },
      data: { status: OrderStatus.PACKED, packedAt: new Date() },
    });

    await recordTransition(tx, order.id, order.status, OrderStatus.PACKED, actorMembershipId);
    await writeAuditLog(tx, {
      tenantId, membershipId: actorMembershipId,
      action: "order.packed", entityType: "Order", entityId: order.id,
      before: { status: order.status }, after: { status: OrderStatus.PACKED },
    });

    return updated;
  });
}

/**
 * Dispatch: release the reservation and physically deduct, in that order and in
 * the same transaction. Doing only one leaves the ledger permanently wrong.
 */
export async function dispatchOrder(
  tenantId: string,
  orderId: string,
  actorMembershipId?: string,
) {
  return withTenantTransaction(tenantId, async (tx) => {
    const order = await tx.order.findFirst({
      where: { id: orderId, tenantId },
      include: { items: true },
    });
    if (!order) throw new NotFoundError("Order");

    assertTransition(order.status, OrderStatus.DISPATCHED);

    const lines = toStockLines(order.items);
    await releaseReservation(tx, tenantId, lines, { type: "ORDER", id: order.id }, actorMembershipId);
    const costs = await deductStock(tx, tenantId, lines, { type: "ORDER", id: order.id }, actorMembershipId);

    // Write back the cost actually consumed so margin reporting reflects the
    // batch that shipped, not the average at the time of ordering.
    for (const item of order.items) {
      const cost = costs.find((c) => c.variantId === item.variantId);
      if (!cost) continue;
      await tx.orderItem.update({
        where: { id: item.id },
        data: {
          costPriceAtSale: item.quantity.isZero()
            ? 0
            : Math.round(cost.consumedCost / item.quantity.toNumber()),
          quantityShipped: item.quantity,
        },
      });
    }

    const updated = await tx.order.update({
      where: { id: order.id },
      data: { status: OrderStatus.DISPATCHED, dispatchedAt: new Date() },
    });

    await recordTransition(tx, order.id, order.status, OrderStatus.DISPATCHED, actorMembershipId);
    await writeAuditLog(tx, {
      tenantId, membershipId: actorMembershipId,
      action: "order.dispatched", entityType: "Order", entityId: order.id,
      before: { status: order.status }, after: { status: OrderStatus.DISPATCHED },
    });

    return updated;
  });
}

export async function cancelOrder(
  tenantId: string,
  orderId: string,
  reason: string,
  actorMembershipId?: string,
) {
  return withTenantTransaction(tenantId, async (tx) => {
    const order = await tx.order.findFirst({
      where: { id: orderId, tenantId },
      include: { items: true },
    });
    if (!order) throw new NotFoundError("Order");

    assertTransition(order.status, OrderStatus.CANCELLED);

    // Only release if stock is actually held. Cancelling a DRAFT would
    // otherwise decrement a reservation that was never taken.
    if (RESERVED_STATUSES.includes(order.status)) {
      await releaseReservation(
        tx, tenantId, toStockLines(order.items),
        { type: "ORDER_CANCEL", id: order.id }, actorMembershipId,
      );
    }

    // A credit order that never shipped must not stay on the customer's books.
    if (order.paymentMethod === PaymentMethod.CREDIT) {
      const customer = await tx.customerProfile.findFirst({
        where: { tenantId, membershipId: order.membershipId },
        select: { id: true, outstandingAmount: true },
      });
      if (customer) {
        await appendCreditEntry(tx, {
          tenantId,
          customerProfileId: customer.id,
          orderId: order.id,
          type: CreditEntryType.CREDIT_NOTE,
          amount: -order.totalAmount,
          currentOutstanding: customer.outstandingAmount,
          description: `Cancelled order ${order.orderNumber}`,
        });
      }
    }

    const updated = await tx.order.update({
      where: { id: order.id },
      data: { status: OrderStatus.CANCELLED, cancelledAt: new Date(), cancellationReason: reason },
    });

    await recordTransition(tx, order.id, order.status, OrderStatus.CANCELLED, actorMembershipId, reason);
    await writeAuditLog(tx, {
      tenantId, membershipId: actorMembershipId,
      action: "order.cancelled", entityType: "Order", entityId: order.id,
      before: { status: order.status }, after: { status: OrderStatus.CANCELLED, reason },
    });

    return updated;
  });
}

/**
 * Sweep expired reservations for unpaid online orders. Invoked by a scheduled
 * job, which is why it takes no request context and cancels rather than deletes
 * — the customer should see why their order lapsed.
 */
export async function expireStaleReservations(tenantId: string): Promise<number> {
  const stale = await withTenantTransaction(tenantId, async (tx) =>
    tx.order.findMany({
      where: {
        tenantId,
        status: OrderStatus.PENDING,
        paymentStatus: PaymentStatus.PENDING,
        reservationExpiresAt: { lt: new Date() },
      },
      select: { id: true },
      take: 100,
    }),
  );

  let cancelled = 0;
  for (const { id } of stale) {
    try {
      await cancelOrder(tenantId, id, "Payment not completed in time");
      cancelled += 1;
    } catch (err) {
      // One bad order must not stop the sweep.
      logger.error({ err, orderId: id, tenantId }, "failed to expire reservation");
    }
  }
  return cancelled;
}

/* ── Invoice ────────────────────────────────────────────────────────────── */

async function generateInvoice(tx: PrismaTx, tenantId: string, orderId: string) {
  const existing = await tx.invoice.findFirst({
    where: { tenantId, orderId, type: InvoiceType.TAX_INVOICE, cancelledAt: null },
  });
  // Idempotent: a webhook retry must not burn a second invoice number.
  if (existing) return existing;

  const order = await tx.order.findFirstOrThrow({
    where: { id: orderId, tenantId },
    include: { membership: { select: { customerProfile: { select: { gstin: true } } } } },
  });

  const tenant = await loadTenantContext(tx, tenantId);
  const snapshot = order.addressSnapshot as { shipping?: { stateCode?: string } } | null;
  const placeOfSupply = snapshot?.shipping?.stateCode ?? tenant.stateCode;

  const invoiceNumber = await nextDocumentNumber(tx, tenantId, "INVOICE", {
    prefix: tenant.invoicePrefix,
  });

  return tx.invoice.create({
    data: {
      tenantId,
      orderId,
      invoiceNumber,
      type: InvoiceType.TAX_INVOICE,
      financialYear: financialYear(),
      sellerGstin: tenant.gstin,
      buyerGstin: order.membership.customerProfile?.gstin ?? null,
      placeOfSupplyStateCode: placeOfSupply,
      isInterState: tenant.stateCode !== placeOfSupply,
      subtotal: order.subtotal,
      discountAmount: order.discountAmount,
      taxableAmount: order.taxableAmount,
      cgstAmount: order.cgstAmount,
      sgstAmount: order.sgstAmount,
      igstAmount: order.igstAmount,
      cessAmount: order.cessAmount,
      roundOffAmount: order.roundOffAmount,
      totalAmount: order.totalAmount,
      amountInWords: amountInWords(order.totalAmount),
    },
  });
}

/* ── Helpers ────────────────────────────────────────────────────────────── */

async function loadTenantContext(tx: PrismaTx, tenantId: string) {
  const tenant = await tx.tenant.findUnique({
    where: { id: tenantId },
    select: { stateCode: true, gstin: true, gstTreatment: true, settings: true },
  });
  if (!tenant) throw new NotFoundError("Tenant");
  if (!tenant.stateCode) {
    // Without a seller state code the CGST/SGST vs IGST decision is undefined,
    // so we refuse rather than guess and produce an unfilable return.
    throw new BadRequestError(
      "Tenant state code is not configured. Set it in settings before taking orders.",
    );
  }
  return {
    stateCode: tenant.stateCode,
    gstin: tenant.gstin,
    gstTreatment: tenant.gstTreatment,
    orderPrefix: tenant.settings?.orderPrefix ?? "ORD",
    invoicePrefix: tenant.settings?.invoicePrefix ?? "INV",
    stockReservationMinutes: tenant.settings?.stockReservationMinutes ?? 30,
    freeDeliveryThreshold: tenant.settings?.freeDeliveryThreshold ?? null,
    defaultDeliveryCharge: tenant.settings?.defaultDeliveryCharge ?? 0,
  };
}

async function loadCustomerContext(tx: PrismaTx, tenantId: string, membershipId: string) {
  return tx.customerProfile.findFirst({
    where: { tenantId, membershipId, deletedAt: null },
    select: {
      id: true, gstin: true, priceTierId: true, creditLimit: true,
      outstandingAmount: true, creditDays: true, isCreditBlocked: true,
    },
  });
}

function assertCreditAvailable(
  customer: Awaited<ReturnType<typeof loadCustomerContext>>,
  orderTotal: Paise,
): void {
  if (!customer) {
    throw new BadRequestError("Credit orders require a registered customer account");
  }
  if (customer.isCreditBlocked) {
    throw new CreditLimitExceededError({
      creditLimit: customer.creditLimit,
      outstanding: customer.outstandingAmount,
      orderTotal,
    });
  }
  if (customer.outstandingAmount + orderTotal > customer.creditLimit) {
    throw new CreditLimitExceededError({
      creditLimit: customer.creditLimit,
      outstanding: customer.outstandingAmount,
      orderTotal,
    });
  }
}

/**
 * Append to the receivables ledger and refresh the cached outstanding balance.
 * The ledger is the truth; `outstandingAmount` exists so the customer list can
 * be sorted without a correlated aggregate on every row.
 */
async function appendCreditEntry(
  tx: PrismaTx,
  input: {
    tenantId: string;
    customerProfileId: string;
    orderId?: string;
    type: CreditEntryType;
    amount: Paise;
    currentOutstanding: Paise;
    dueDate?: Date;
    description?: string;
  },
): Promise<void> {
  const balanceAfter = input.currentOutstanding + input.amount;

  await tx.creditLedgerEntry.create({
    data: {
      tenantId: input.tenantId,
      customerProfileId: input.customerProfileId,
      orderId: input.orderId ?? null,
      type: input.type,
      amount: input.amount,
      balanceAfter,
      dueDate: input.dueDate ?? null,
      description: input.description ?? null,
    },
  });

  await tx.customerProfile.update({
    where: { id: input.customerProfileId },
    data: { outstandingAmount: balanceAfter },
  });
}

async function computeShippingCharge(
  tx: PrismaTx,
  tenantId: string,
  taxableAmount: Paise,
): Promise<Paise> {
  const settings = await tx.tenantSettings.findFirst({
    where: { tenantId },
    select: { defaultDeliveryCharge: true, freeDeliveryThreshold: true },
  });
  if (!settings) return 0;
  if (settings.freeDeliveryThreshold !== null && taxableAmount >= settings.freeDeliveryThreshold) {
    return 0;
  }
  return settings.defaultDeliveryCharge;
}

function toStockLines(
  items: Array<{ variantId: string; warehouseId: string | null; quantity: Prisma.Decimal }>,
): StockLine[] {
  return items
    .filter((i): i is typeof i & { warehouseId: string } => i.warehouseId !== null)
    .map((i) => ({ variantId: i.variantId, warehouseId: i.warehouseId, quantity: i.quantity }));
}

function snapshotAddress(a: {
  contactName: string; contactPhone: string; line1: string; line2: string | null;
  city: string; state: string; stateCode: string; pincode: string;
}) {
  return {
    contactName: a.contactName, contactPhone: a.contactPhone,
    line1: a.line1, line2: a.line2, city: a.city,
    state: a.state, stateCode: a.stateCode, pincode: a.pincode,
  };
}

async function recordTransition(
  tx: PrismaTx,
  orderId: string,
  from: OrderStatus,
  to: OrderStatus,
  membershipId?: string,
  notes?: string,
): Promise<void> {
  await tx.orderStatusHistory.create({
    data: { orderId, fromStatus: from, toStatus: to, notes: notes ?? null, changedByMembershipId: membershipId ?? null },
  });
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

export const __testing = { ALLOWED_TRANSITIONS, StockMovementType };
