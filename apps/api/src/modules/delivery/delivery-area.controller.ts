import type { Request, Response } from "express";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { NotFoundError } from "@/lib/errors";
import { requireTenant } from "@/lib/tenant";

/**
 * Serviceable pincodes for the storefront's delivery checker.
 *
 * `checkDelivery` is public and deliberately never 404s: "we don't deliver
 * there yet" is a normal, expected answer for an anonymous shopper, not an
 * error condition.
 */

const PINCODE_RE = /^[1-9][0-9]{5}$/;

/* ── Schemas ────────────────────────────────────────────────────────────── */

export const checkDeliverySchema = z.object({
  pincode: z.string().regex(PINCODE_RE, "Enter a valid 6-digit pincode"),
});

export const createDeliveryAreaSchema = z.object({
  pincode: z.string().regex(PINCODE_RE, "Enter a valid 6-digit pincode"),
  label: z.string().trim().max(120).optional(),
  isActive: z.boolean().default(true),
  deliveryChargePaise: z.number().int().nonnegative().default(0),
});

export const updateDeliveryAreaSchema = createDeliveryAreaSchema.partial();

export const deliveryAreaParamsSchema = z.object({ id: z.string().uuid() });

/* ── Public ─────────────────────────────────────────────────────────────── */

export async function checkDelivery(req: Request, res: Response): Promise<void> {
  const tenantId = requireTenant(req);
  const { pincode } = req.query as unknown as z.infer<typeof checkDeliverySchema>;

  const area = await prisma.deliveryArea.findFirst({
    where: { tenantId, pincode, isActive: true },
    select: { pincode: true, label: true, deliveryChargePaise: true },
  });

  res.json({ available: area !== null, area });
}

/* ── Admin CRUD ─────────────────────────────────────────────────────────── */

export async function listDeliveryAreas(req: Request, res: Response): Promise<void> {
  const tenantId = requireTenant(req);
  const areas = await prisma.deliveryArea.findMany({
    where: { tenantId },
    orderBy: [{ pincode: "asc" }],
  });
  res.json({ data: areas });
}

export async function createDeliveryArea(req: Request, res: Response): Promise<void> {
  const tenantId = requireTenant(req);
  const input = req.body as z.infer<typeof createDeliveryAreaSchema>;

  const area = await prisma.deliveryArea.create({
    data: {
      tenantId,
      pincode: input.pincode,
      label: input.label ?? null,
      isActive: input.isActive,
      deliveryChargePaise: input.deliveryChargePaise,
    },
  });

  res.status(201).json(area);
}

export async function updateDeliveryArea(req: Request, res: Response): Promise<void> {
  const tenantId = requireTenant(req);
  const { id } = req.params as z.infer<typeof deliveryAreaParamsSchema>;
  const input = req.body as z.infer<typeof updateDeliveryAreaSchema>;

  const existing = await prisma.deliveryArea.findFirst({ where: { id, tenantId } });
  if (!existing) throw new NotFoundError("Delivery area");

  const area = await prisma.deliveryArea.update({
    where: { id },
    data: {
      ...(input.pincode !== undefined ? { pincode: input.pincode } : {}),
      ...(input.label !== undefined ? { label: input.label } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      ...(input.deliveryChargePaise !== undefined
        ? { deliveryChargePaise: input.deliveryChargePaise }
        : {}),
    },
  });

  res.json(area);
}

export async function deleteDeliveryArea(req: Request, res: Response): Promise<void> {
  const tenantId = requireTenant(req);
  const { id } = req.params as z.infer<typeof deliveryAreaParamsSchema>;

  const existing = await prisma.deliveryArea.findFirst({ where: { id, tenantId } });
  if (!existing) throw new NotFoundError("Delivery area");

  await prisma.deliveryArea.delete({ where: { id } });

  res.status(204).send();
}
