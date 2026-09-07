import type { Request, Response } from "express";
import { AddressType } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { NotFoundError, UnauthorizedError } from "@/lib/errors";

/**
 * Customer addresses.
 *
 * `stateCode` is not cosmetic — it decides CGST+SGST versus IGST on every
 * invoice raised against this address, so it is required and validated rather
 * than derived from a free-text state name.
 */

const STATE_CODES = new Set([
  "01","02","03","04","05","06","07","08","09","10","11","12","13","14","15","16","17","18",
  "19","20","21","22","23","24","25","26","27","28","29","30","31","32","33","34","35","36","37","38",
]);

export const createAddressSchema = z.object({
  label: z.string().max(80).optional(),
  type: z.nativeEnum(AddressType).default(AddressType.SHIPPING),
  contactName: z.string().min(1).max(80).trim(),
  contactPhone: z.string().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number"),
  line1: z.string().min(1).max(200).trim(),
  line2: z.string().max(200).trim().optional(),
  landmark: z.string().max(120).trim().optional(),
  city: z.string().min(1).max(80).trim(),
  state: z.string().min(1).max(80).trim(),
  stateCode: z
    .string()
    .length(2)
    .refine((c) => STATE_CODES.has(c), "Not a valid Indian GST state code"),
  pincode: z.string().regex(/^[1-9]\d{5}$/, "Enter a valid 6-digit pincode"),
  isDefault: z.boolean().default(false),
});

export const addressParamsSchema = z.object({ id: z.string().uuid() });

function auth(req: Request) {
  if (!req.auth) throw new UnauthorizedError();
  return req.auth;
}

export async function listAddresses(req: Request, res: Response): Promise<void> {
  const { tenantId, membershipId } = auth(req);
  const data = await prisma.address.findMany({
    where: { tenantId, membershipId, deletedAt: null },
    orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
  });
  res.json({ data });
}

export async function createAddress(req: Request, res: Response): Promise<void> {
  const { tenantId, membershipId } = auth(req);
  const input = req.body as z.infer<typeof createAddressSchema>;

  const address = await prisma.$transaction(async (tx) => {
    // Exactly one default. Clearing the others first keeps that true without a
    // partial unique index, which Prisma cannot express.
    if (input.isDefault) {
      await tx.address.updateMany({
        where: { tenantId, membershipId },
        data: { isDefault: false },
      });
    }

    const count = await tx.address.count({ where: { tenantId, membershipId, deletedAt: null } });

    return tx.address.create({
      data: {
        tenantId,
        membershipId,
        label: input.label ?? null,
        type: input.type,
        contactName: input.contactName,
        contactPhone: input.contactPhone,
        line1: input.line1,
        line2: input.line2 ?? null,
        landmark: input.landmark ?? null,
        city: input.city,
        state: input.state,
        stateCode: input.stateCode,
        pincode: input.pincode,
        // The first address a customer saves is their default whether they
        // ticked the box or not — otherwise checkout has nothing preselected.
        isDefault: input.isDefault || count === 0,
      },
    });
  });

  res.status(201).json(address);
}

export async function deleteAddress(req: Request, res: Response): Promise<void> {
  const { tenantId, membershipId } = auth(req);
  const { id } = req.params as z.infer<typeof addressParamsSchema>;

  const existing = await prisma.address.findFirst({
    where: { id, tenantId, membershipId, deletedAt: null },
    select: { id: true },
  });
  if (!existing) throw new NotFoundError("Address");

  // Soft delete: past orders reference this row, and their invoices must keep
  // resolving even after the customer removes the address from their book.
  await prisma.address.update({ where: { id }, data: { deletedAt: new Date() } });
  res.status(204).send();
}
