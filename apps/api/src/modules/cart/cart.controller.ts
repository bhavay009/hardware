import type { Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { BadRequestError, NotFoundError, UnauthorizedError } from "@/lib/errors";
import { multiplyPaise } from "@/lib/money";
import { resolveUnitPrice } from "@/modules/pricing/pricing.service";
import { getAvailableQuantity } from "@/modules/inventory/stock.service";

/**
 * Cart.
 *
 * The cart is a *draft*, never a reservation — stock is only held once an order
 * is placed. Holding stock from the moment something enters a cart is how a
 * shop ends up unable to sell anything on a busy day.
 *
 * Prices are therefore recomputed on every read, and the price captured at
 * add-time is kept so the UI can show the customer exactly what moved. Silently
 * repricing a contractor's basket between adding and paying is how you lose a
 * contractor.
 */

export const addItemSchema = z.object({
  variantId: z.string().uuid(),
  quantity: z.coerce.number().positive().max(100000),
});

export const updateItemSchema = z.object({
  quantity: z.coerce.number().nonnegative().max(100000),
});

export const itemParamsSchema = z.object({ variantId: z.string().uuid() });

function auth(req: Request) {
  if (!req.auth) throw new UnauthorizedError();
  return req.auth;
}

/** Carts are created lazily — an empty cart row for every visitor is landfill. */
async function getOrCreateCart(tenantId: string, membershipId: string) {
  const existing = await prisma.cart.findFirst({ where: { tenantId, membershipId } });
  if (existing) return existing;
  return prisma.cart.create({ data: { tenantId, membershipId } });
}

export async function getCart(req: Request, res: Response): Promise<void> {
  const { tenantId, membershipId } = auth(req);
  const cart = await getOrCreateCart(tenantId, membershipId);
  res.json(await buildCartView(tenantId, membershipId, cart.id));
}

export async function addItem(req: Request, res: Response): Promise<void> {
  const { tenantId, membershipId } = auth(req);
  const input = req.body as z.infer<typeof addItemSchema>;

  const variant = await prisma.productVariant.findFirst({
    where: { id: input.variantId, tenantId, isActive: true, deletedAt: null },
    select: { id: true, sellingPrice: true, minOrderQuantity: true, maxOrderQuantity: true, stepQuantity: true },
  });
  if (!variant) throw new NotFoundError("Product variant");

  const qty = new Prisma.Decimal(input.quantity);

  if (qty.lessThan(variant.minOrderQuantity)) {
    throw new BadRequestError(
      `Minimum order quantity is ${variant.minOrderQuantity.toString()}`,
    );
  }
  if (variant.maxOrderQuantity && qty.greaterThan(variant.maxOrderQuantity)) {
    throw new BadRequestError(`Maximum order quantity is ${variant.maxOrderQuantity.toString()}`);
  }
  // Steel is sold in bundles of ten, wire in 90 m coils. An order of 3.5 coils
  // cannot be picked, so reject it at the boundary rather than at the godown.
  if (!qty.modulo(variant.stepQuantity).isZero()) {
    throw new BadRequestError(
      `Quantity must be a multiple of ${variant.stepQuantity.toString()}`,
    );
  }

  const cart = await getOrCreateCart(tenantId, membershipId);

  await prisma.cartItem.upsert({
    where: { cartId_variantId: { cartId: cart.id, variantId: variant.id } },
    create: {
      cartId: cart.id,
      variantId: variant.id,
      quantity: qty,
      priceAtAdd: variant.sellingPrice,
    },
    update: { quantity: { increment: qty } },
  });

  res.status(201).json(await buildCartView(tenantId, membershipId, cart.id));
}

export async function updateItem(req: Request, res: Response): Promise<void> {
  const { tenantId, membershipId } = auth(req);
  const { variantId } = req.params as z.infer<typeof itemParamsSchema>;
  const { quantity } = req.body as z.infer<typeof updateItemSchema>;

  const cart = await getOrCreateCart(tenantId, membershipId);

  if (quantity === 0) {
    // Setting quantity to zero is the same intent as removing. Treating it as a
    // delete avoids a zero-quantity line the checkout then has to filter out.
    await prisma.cartItem.deleteMany({ where: { cartId: cart.id, variantId } });
  } else {
    await prisma.cartItem.update({
      where: { cartId_variantId: { cartId: cart.id, variantId } },
      data: { quantity: new Prisma.Decimal(quantity) },
    });
  }

  res.json(await buildCartView(tenantId, membershipId, cart.id));
}

export async function removeItem(req: Request, res: Response): Promise<void> {
  const { tenantId, membershipId } = auth(req);
  const { variantId } = req.params as z.infer<typeof itemParamsSchema>;
  const cart = await getOrCreateCart(tenantId, membershipId);
  await prisma.cartItem.deleteMany({ where: { cartId: cart.id, variantId } });
  res.json(await buildCartView(tenantId, membershipId, cart.id));
}

export async function clearCart(req: Request, res: Response): Promise<void> {
  const { tenantId, membershipId } = auth(req);
  const cart = await getOrCreateCart(tenantId, membershipId);
  await prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
  res.status(204).send();
}

/**
 * Builds the cart view: live prices, live availability, and a per-line flag for
 * anything the customer needs to be told about before checkout.
 */
async function buildCartView(tenantId: string, membershipId: string, cartId: string) {
  const [items, customer] = await Promise.all([
    prisma.cartItem.findMany({
      where: { cartId },
      orderBy: { createdAt: "asc" },
      include: {
        variant: {
          select: {
            id: true, sku: true, name: true, unit: true, mrp: true, sellingPrice: true,
            product: {
              select: {
                name: true, slug: true,
                taxRate: { select: { ratePercent: true } },
                images: { where: { isPrimary: true }, take: 1, select: { url: true } },
              },
            },
          },
        },
      },
    }),
    prisma.customerProfile.findFirst({
      where: { tenantId, membershipId },
      select: { priceTierId: true },
    }),
  ]);

  const lines = [];
  let subtotal = 0;
  let estimatedTax = 0;

  for (const item of items) {
    const price = await resolveUnitPrice(
      prisma as never,
      tenantId,
      item.variantId,
      item.quantity,
      customer?.priceTierId ?? null,
    );

    const available = await getAvailableQuantity(prisma as never, tenantId, item.variantId);
    const lineTotal = multiplyPaise(price.unitPrice, item.quantity);
    const rate = item.variant.product.taxRate?.ratePercent ?? new Prisma.Decimal(0);

    subtotal += lineTotal;
    estimatedTax += Math.round(lineTotal * rate.toNumber() / 100);

    lines.push({
      variantId: item.variantId,
      sku: item.variant.sku,
      productName: item.variant.product.name,
      productSlug: item.variant.product.slug,
      variantName: item.variant.name,
      image: item.variant.product.images[0]?.url ?? null,
      unit: item.variant.unit,
      quantity: item.quantity.toString(),
      unitPrice: price.unitPrice,
      mrp: price.mrp,
      lineTotal,
      priceSource: price.source,
      availableQuantity: available.toString(),
      // Three distinct signals, because the customer's next action differs for
      // each: reduce the quantity, remove the line, or just acknowledge.
      isOutOfStock: available.lessThanOrEqualTo(0),
      exceedsAvailable: available.lessThan(item.quantity),
      priceChanged: price.unitPrice !== item.priceAtAdd,
      priceAtAdd: item.priceAtAdd,
    });
  }

  return {
    cartId,
    lines,
    summary: {
      itemCount: lines.length,
      subtotal,
      estimatedTax,
      // Explicitly "estimated": shipping and the CGST/SGST-vs-IGST split are
      // not known until a delivery address is chosen at checkout.
      estimatedTotal: subtotal + estimatedTax,
    },
    hasBlockingIssues: lines.some((l) => l.isOutOfStock || l.exceedsAvailable),
  };
}
