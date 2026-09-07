import type { Request, Response } from "express";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { NotFoundError } from "@/lib/errors";
import { requireTenant } from "@/lib/tenant";

/**
 * Customer testimonials for the storefront.
 *
 * Reads are anonymous (the storefront is crawlable); writes are admin-only.
 * There is no soft-delete trail here — unlike orders/invoices, a testimonial
 * carries no financial or audit obligation, so a delete is a real delete.
 */

/* ── Schemas ────────────────────────────────────────────────────────────── */

export const listTestimonialsSchema = z.object({
  featured: z.coerce.boolean().optional(),
});

export const createTestimonialSchema = z.object({
  quote: z.string().trim().min(1).max(500),
  authorName: z.string().trim().min(1).max(80),
  authorRole: z.string().trim().max(80).optional(),
  authorCompany: z.string().trim().max(80).optional(),
  isFeatured: z.boolean().default(false),
  sortOrder: z.number().int().default(0),
  isActive: z.boolean().default(true),
});

export const updateTestimonialSchema = createTestimonialSchema.partial();

export const testimonialParamsSchema = z.object({ id: z.string().uuid() });

/* ── Handlers ───────────────────────────────────────────────────────────── */

export async function listTestimonials(req: Request, res: Response): Promise<void> {
  const tenantId = requireTenant(req);
  const q = req.query as unknown as z.infer<typeof listTestimonialsSchema>;

  const testimonials = await prisma.testimonial.findMany({
    where: {
      tenantId,
      isActive: true,
      ...(q.featured ? { isFeatured: true } : {}),
    },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
  });

  res.json({ data: testimonials });
}

export async function createTestimonial(req: Request, res: Response): Promise<void> {
  const tenantId = requireTenant(req);
  const input = req.body as z.infer<typeof createTestimonialSchema>;

  const testimonial = await prisma.testimonial.create({
    data: {
      tenantId,
      quote: input.quote,
      authorName: input.authorName,
      authorRole: input.authorRole ?? null,
      authorCompany: input.authorCompany ?? null,
      isFeatured: input.isFeatured,
      sortOrder: input.sortOrder,
      isActive: input.isActive,
    },
  });

  res.status(201).json(testimonial);
}

export async function updateTestimonial(req: Request, res: Response): Promise<void> {
  const tenantId = requireTenant(req);
  const { id } = req.params as z.infer<typeof testimonialParamsSchema>;
  const input = req.body as z.infer<typeof updateTestimonialSchema>;

  const existing = await prisma.testimonial.findFirst({ where: { id, tenantId } });
  if (!existing) throw new NotFoundError("Testimonial");

  const testimonial = await prisma.testimonial.update({
    where: { id },
    data: {
      ...(input.quote !== undefined ? { quote: input.quote } : {}),
      ...(input.authorName !== undefined ? { authorName: input.authorName } : {}),
      ...(input.authorRole !== undefined ? { authorRole: input.authorRole } : {}),
      ...(input.authorCompany !== undefined ? { authorCompany: input.authorCompany } : {}),
      ...(input.isFeatured !== undefined ? { isFeatured: input.isFeatured } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    },
  });

  res.json(testimonial);
}

export async function deleteTestimonial(req: Request, res: Response): Promise<void> {
  const tenantId = requireTenant(req);
  const { id } = req.params as z.infer<typeof testimonialParamsSchema>;

  const existing = await prisma.testimonial.findFirst({ where: { id, tenantId } });
  if (!existing) throw new NotFoundError("Testimonial");

  await prisma.testimonial.delete({ where: { id } });

  res.status(204).send();
}
