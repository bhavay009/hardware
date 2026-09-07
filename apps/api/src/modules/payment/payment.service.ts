import { createHmac, timingSafeEqual } from "node:crypto";
import Razorpay from "razorpay";
import {
  PaymentDirection,
  PaymentGateway,
  PaymentMethod,
  PaymentStatus,
  Prisma,
} from "@prisma/client";
import { env, razorpayConfigured } from "@/config/env";
import { prisma, withTenantTransaction } from "@/lib/prisma";
import { BadRequestError, NotFoundError, PaymentError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { confirmOrder } from "@/modules/order/order.service";
import { writeAuditLog } from "@/shared/audit";

/**
 * Razorpay integration.
 *
 * Two independent confirmation paths, because neither is sufficient alone:
 *
 *   1. Client callback → verifyPaymentSignature(). Fast, gives the customer
 *      immediate feedback, but the client can simply never call it (closed tab,
 *      dead battery, flaky network on a construction site).
 *   2. Webhook → handleWebhook(). Authoritative and retried by Razorpay, but
 *      arrives seconds-to-minutes later.
 *
 * Both funnel into the same idempotent `settlePayment`, so whichever wins, the
 * order is confirmed exactly once.
 */

let client: Razorpay | null = null;

function razorpay(): Razorpay {
  if (!razorpayConfigured) {
    throw new PaymentError("Online payments are not configured for this environment");
  }
  client ??= new Razorpay({
    key_id: env.RAZORPAY_KEY_ID!,
    key_secret: env.RAZORPAY_KEY_SECRET!,
  });
  return client;
}

/* ── Create gateway order ───────────────────────────────────────────────── */

export async function createGatewayOrder(input: {
  tenantId: string;
  orderId: string;
  membershipId: string;
}) {
  const order = await prisma.order.findFirst({
    where: { id: input.orderId, tenantId: input.tenantId },
    select: {
      id: true, orderNumber: true, totalAmount: true, paidAmount: true,
      paymentStatus: true, membershipId: true,
    },
  });
  if (!order) throw new NotFoundError("Order");
  if (order.paymentStatus === PaymentStatus.PAID) {
    throw new BadRequestError("This order is already paid");
  }

  const amountDue = order.totalAmount - order.paidAmount;
  if (amountDue <= 0) throw new BadRequestError("Nothing left to pay on this order");

  const gatewayOrder = await razorpay().orders.create({
    // Razorpay takes the smallest currency unit — paise — which is exactly how
    // we store money, so there is no conversion and no rounding here.
    amount: amountDue,
    currency: "INR",
    receipt: order.orderNumber,
    notes: { orderId: order.id, tenantId: input.tenantId },
  });

  const payment = await prisma.payment.create({
    data: {
      tenantId: input.tenantId,
      orderId: order.id,
      direction: PaymentDirection.INBOUND,
      method: PaymentMethod.ONLINE,
      gateway: PaymentGateway.RAZORPAY,
      status: PaymentStatus.PENDING,
      amount: amountDue,
      gatewayOrderId: gatewayOrder.id,
      recordedByMembershipId: input.membershipId,
    },
  });

  return {
    paymentId: payment.id,
    gatewayOrderId: gatewayOrder.id,
    amount: amountDue,
    currency: "INR",
    keyId: env.RAZORPAY_KEY_ID,
  };
}

/* ── Client-callback verification ───────────────────────────────────────── */

export async function verifyPaymentSignature(input: {
  tenantId: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
}) {
  // HMAC over `order_id|payment_id` with the API secret. Without this check any
  // client could POST a fabricated success and get a free order.
  const expected = createHmac("sha256", env.RAZORPAY_KEY_SECRET!)
    .update(`${input.razorpayOrderId}|${input.razorpayPaymentId}`)
    .digest("hex");

  if (!safeEqual(expected, input.razorpaySignature)) {
    logger.warn(
      { tenantId: input.tenantId, gatewayOrderId: input.razorpayOrderId },
      "razorpay signature verification failed",
    );
    throw new PaymentError("Payment verification failed");
  }

  return settlePayment({
    tenantId: input.tenantId,
    gatewayOrderId: input.razorpayOrderId,
    gatewayPaymentId: input.razorpayPaymentId,
    signature: input.razorpaySignature,
    source: "callback",
  });
}

/* ── Webhook ────────────────────────────────────────────────────────────── */

/**
 * Webhook handler.
 *
 * `rawBody` must be the exact bytes Razorpay sent. Re-serialising the parsed
 * JSON changes key order and whitespace, and the HMAC will never match — this
 * is the single most common reason webhook verification "mysteriously" fails.
 */
export async function handleWebhook(rawBody: Buffer, signature: string): Promise<void> {
  if (!env.RAZORPAY_WEBHOOK_SECRET) {
    throw new PaymentError("Webhook secret is not configured");
  }

  const expected = createHmac("sha256", env.RAZORPAY_WEBHOOK_SECRET)
    .update(rawBody)
    .digest("hex");

  if (!safeEqual(expected, signature)) {
    logger.warn("razorpay webhook signature mismatch");
    throw new PaymentError("Invalid webhook signature");
  }

  const event = JSON.parse(rawBody.toString("utf8")) as RazorpayWebhookEvent;
  const entity = event.payload?.payment?.entity;
  if (!entity) return;

  const tenantId = entity.notes?.tenantId;
  if (!tenantId) {
    logger.error({ event: event.event, paymentId: entity.id }, "webhook without tenant context");
    return;
  }

  switch (event.event) {
    case "payment.captured":
      await settlePayment({
        tenantId,
        gatewayOrderId: entity.order_id,
        gatewayPaymentId: entity.id,
        source: "webhook",
      });
      break;

    case "payment.failed":
      await markPaymentFailed(tenantId, entity.order_id, entity.error_description ?? "Payment failed");
      break;

    default:
      // Razorpay sends many event types; unhandled ones are not errors.
      logger.debug({ event: event.event }, "unhandled razorpay webhook event");
  }
}

interface RazorpayWebhookEvent {
  event: string;
  payload?: {
    payment?: {
      entity: {
        id: string;
        order_id: string;
        error_description?: string;
        notes?: { tenantId?: string; orderId?: string };
      };
    };
  };
}

/* ── Settlement ─────────────────────────────────────────────────────────── */

/**
 * Idempotent settlement. Callback and webhook race constantly; the first to
 * arrive settles, the second finds the payment already PAID and returns without
 * double-crediting the order or confirming it twice.
 */
async function settlePayment(input: {
  tenantId: string;
  gatewayOrderId: string;
  gatewayPaymentId: string;
  signature?: string;
  source: "callback" | "webhook";
}) {
  const result = await withTenantTransaction(input.tenantId, async (tx) => {
    const payment = await tx.payment.findFirst({
      where: { tenantId: input.tenantId, gatewayOrderId: input.gatewayOrderId },
      include: { order: { select: { id: true, totalAmount: true, paidAmount: true } } },
    });

    if (!payment) throw new NotFoundError("Payment");
    if (payment.status === PaymentStatus.PAID) {
      return { alreadySettled: true, orderId: payment.orderId };
    }

    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: PaymentStatus.PAID,
        gatewayPaymentId: input.gatewayPaymentId,
        gatewaySignature: input.signature ?? null,
        paidAt: new Date(),
      },
    });

    if (payment.order) {
      const paidAmount = payment.order.paidAmount + payment.amount;
      await tx.order.update({
        where: { id: payment.order.id },
        data: {
          paidAmount,
          paymentStatus:
            paidAmount >= payment.order.totalAmount
              ? PaymentStatus.PAID
              : PaymentStatus.PARTIALLY_PAID,
        },
      });
    }

    await writeAuditLog(tx, {
      tenantId: input.tenantId,
      action: "payment.settled",
      entityType: "Payment",
      entityId: payment.id,
      after: { gatewayPaymentId: input.gatewayPaymentId, source: input.source },
    });

    return { alreadySettled: false, orderId: payment.orderId };
  });

  // Confirming happens in its own transaction, after the payment transaction
  // has committed. Nesting it would hold the payment row's locks for the whole
  // of invoice generation — including the serialised invoice-number allocation.
  if (!result.alreadySettled && result.orderId) {
    try {
      await confirmOrder(input.tenantId, result.orderId);
    } catch (err) {
      // The money is captured and recorded. A confirmation failure must not
      // surface as a payment failure to the customer — it is an operations
      // problem, and the webhook retry (or a staff action) will resolve it.
      logger.error(
        { err, orderId: result.orderId, tenantId: input.tenantId },
        "payment settled but order confirmation failed — requires manual review",
      );
    }
  }

  return result;
}

async function markPaymentFailed(
  tenantId: string,
  gatewayOrderId: string,
  reason: string,
): Promise<void> {
  await prisma.payment.updateMany({
    where: { tenantId, gatewayOrderId, status: PaymentStatus.PENDING },
    data: { status: PaymentStatus.FAILED, failureReason: reason },
  });
  // The order is intentionally left PENDING: the customer can retry, and the
  // reservation sweeper will release the stock if they never do.
}

/* ── Manual payment (cash, UPI, cheque at the counter) ──────────────────── */

export async function recordManualPayment(input: {
  tenantId: string;
  orderId: string;
  amount: number;
  method: PaymentMethod;
  referenceNumber?: string;
  membershipId: string;
}) {
  return withTenantTransaction(input.tenantId, async (tx) => {
    const order = await tx.order.findFirst({
      where: { id: input.orderId, tenantId: input.tenantId },
      select: { id: true, totalAmount: true, paidAmount: true },
    });
    if (!order) throw new NotFoundError("Order");

    const remaining = order.totalAmount - order.paidAmount;
    if (input.amount > remaining) {
      // Overpayment needs a credit note, not a silently inflated paidAmount.
      throw new BadRequestError(
        `Amount exceeds the outstanding balance of ${remaining} paise on this order`,
      );
    }

    const payment = await tx.payment.create({
      data: {
        tenantId: input.tenantId,
        orderId: order.id,
        direction: PaymentDirection.INBOUND,
        method: input.method,
        gateway: PaymentGateway.MANUAL,
        status: PaymentStatus.PAID,
        amount: input.amount,
        referenceNumber: input.referenceNumber ?? null,
        paidAt: new Date(),
        recordedByMembershipId: input.membershipId,
      },
    });

    const paidAmount = order.paidAmount + input.amount;
    await tx.order.update({
      where: { id: order.id },
      data: {
        paidAmount,
        paymentStatus:
          paidAmount >= order.totalAmount ? PaymentStatus.PAID : PaymentStatus.PARTIALLY_PAID,
      },
    });

    await writeAuditLog(tx, {
      tenantId: input.tenantId,
      membershipId: input.membershipId,
      action: "payment.recorded_manually",
      entityType: "Payment",
      entityId: payment.id,
      after: { amount: input.amount, method: input.method },
    });

    return payment;
  });
}

/**
 * Constant-time comparison. A plain `===` on an HMAC leaks the position of the
 * first differing byte through timing, which is enough to forge a signature
 * given enough attempts.
 */
function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export const __internal = { Prisma };
