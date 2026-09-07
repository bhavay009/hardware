import type { Request, Response } from "express";
import { OrderChannel, OrderStatus, PaymentMethod, Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ForbiddenError, NotFoundError, UnauthorizedError } from "@/lib/errors";
import { PERMISSIONS } from "@/shared/permissions";
import { buildPage, cursorArgs, cursorPaginationSchema } from "@/shared/pagination";
import * as orderService from "./order.service";

export const createOrderSchema = z.object({
  shippingAddressId: z.string().uuid(),
  billingAddressId: z.string().uuid().optional(),
  paymentMethod: z.nativeEnum(PaymentMethod),
  channel: z.nativeEnum(OrderChannel).optional(),
  customerNotes: z.string().max(1000).optional(),
  quotationId: z.string().uuid().optional(),
  // Omit `lines` to check out the caller's current cart — the common path.
  lines: z
    .array(
      z.object({
        variantId: z.string().uuid(),
        quantity: z.coerce.number().positive(),
        warehouseId: z.string().uuid().optional(),
      }),
    )
    .optional(),
});

export const listOrdersSchema = cursorPaginationSchema.extend({
  status: z.nativeEnum(OrderStatus).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

export const orderParamsSchema = z.object({ id: z.string().uuid() });
export const cancelOrderSchema = z.object({ reason: z.string().min(3).max(500) });

function auth(req: Request) {
  if (!req.auth) throw new UnauthorizedError();
  return req.auth;
}

export async function createOrder(req: Request, res: Response): Promise<void> {
  const { tenantId, membershipId } = auth(req);
  const input = req.body as z.infer<typeof createOrderSchema>;

  const lines = input.lines
    ? input.lines.map((l) => ({
        variantId: l.variantId,
        quantity: new Prisma.Decimal(l.quantity),
        warehouseId: l.warehouseId,
      }))
    : await loadCartLines(tenantId, membershipId);

  const order = await orderService.createOrder({
    tenantId,
    membershipId,
    lines,
    shippingAddressId: input.shippingAddressId,
    billingAddressId: input.billingAddressId,
    paymentMethod: input.paymentMethod,
    channel: input.channel,
    customerNotes: input.customerNotes,
    quotationId: input.quotationId,
    createdByMembershipId: membershipId,
  });

  // Clear the cart only after the order has committed. Clearing first means a
  // failed order leaves the customer with an empty cart and nothing to show
  // for it.
  if (!input.lines) {
    await prisma.cartItem.deleteMany({ where: { cart: { tenantId, membershipId } } });
  }

  res.status(201).json(order);
}

async function loadCartLines(tenantId: string, membershipId: string) {
  const items = await prisma.cartItem.findMany({
    where: { cart: { tenantId, membershipId } },
    select: { variantId: true, quantity: true },
  });
  if (items.length === 0) throw new NotFoundError("Cart is empty");
  return items.map((i) => ({ variantId: i.variantId, quantity: i.quantity }));
}

export async function listOrders(req: Request, res: Response): Promise<void> {
  const { tenantId, membershipId, permissions } = auth(req);
  const q = req.query as unknown as z.infer<typeof listOrdersSchema>;

  // A customer holds ORDER_READ_OWN, staff hold ORDER_READ. Scoping here rather
  // than in a separate "my orders" endpoint keeps one code path and removes the
  // chance of the two drifting apart.
  const canReadAll = permissions.has(PERMISSIONS.ORDER_READ);

  const rows = await prisma.order.findMany({
    where: {
      tenantId,
      deletedAt: null,
      ...(canReadAll ? {} : { membershipId }),
      ...(q.status ? { status: q.status } : {}),
      ...(q.from || q.to
        ? { createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } }
        : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    select: {
      id: true, orderNumber: true, status: true, paymentStatus: true, paymentMethod: true,
      totalAmount: true, createdAt: true, expectedDeliveryAt: true,
      _count: { select: { items: true } },
    },
    ...cursorArgs(q.cursor, q.limit),
  });

  res.json(buildPage(rows, q.limit));
}

export async function getOrder(req: Request, res: Response): Promise<void> {
  const { tenantId, membershipId, permissions } = auth(req);
  const { id } = req.params as z.infer<typeof orderParamsSchema>;

  const order = await prisma.order.findFirst({
    where: { id, tenantId, deletedAt: null },
    include: {
      items: true,
      statusHistory: { orderBy: { createdAt: "asc" } },
      invoices: { where: { cancelledAt: null } },
      payments: { select: { id: true, method: true, status: true, amount: true, paidAt: true } },
      shipments: { include: { deliveryTask: { select: { status: true, arrivedAt: true, completedAt: true } } } },
    },
  });

  if (!order) throw new NotFoundError("Order");

  // Ownership check is separate from the query so an unauthorised read returns
  // 403, not 404 — the caller knows the order exists, they just cannot see it.
  if (!permissions.has(PERMISSIONS.ORDER_READ) && order.membershipId !== membershipId) {
    throw new ForbiddenError("You can only view your own orders");
  }

  res.json(order);
}

export async function confirmOrder(req: Request, res: Response): Promise<void> {
  const { tenantId, membershipId } = auth(req);
  const { id } = req.params as z.infer<typeof orderParamsSchema>;
  res.json(await orderService.confirmOrder(tenantId, id, membershipId));
}

export async function packOrder(req: Request, res: Response): Promise<void> {
  const { tenantId, membershipId } = auth(req);
  const { id } = req.params as z.infer<typeof orderParamsSchema>;
  res.json(await orderService.packOrder(tenantId, id, membershipId));
}

export async function dispatchOrder(req: Request, res: Response): Promise<void> {
  const { tenantId, membershipId } = auth(req);
  const { id } = req.params as z.infer<typeof orderParamsSchema>;
  res.json(await orderService.dispatchOrder(tenantId, id, membershipId));
}

export async function cancelOrder(req: Request, res: Response): Promise<void> {
  const { tenantId, membershipId, permissions } = auth(req);
  const { id } = req.params as z.infer<typeof orderParamsSchema>;
  const { reason } = req.body as z.infer<typeof cancelOrderSchema>;

  const order = await prisma.order.findFirst({
    where: { id, tenantId },
    select: { membershipId: true, status: true },
  });
  if (!order) throw new NotFoundError("Order");

  // A customer may cancel their own order, but only while it is still PENDING.
  // Once the warehouse has started picking, cancellation is a staff decision.
  const isOwner = order.membershipId === membershipId;
  const isStaff = permissions.has(PERMISSIONS.ORDER_CANCEL);

  if (!isStaff && !(isOwner && order.status === OrderStatus.PENDING)) {
    throw new ForbiddenError("This order can no longer be cancelled from your account");
  }

  res.json(await orderService.cancelOrder(tenantId, id, reason, membershipId));
}
