import type { Request, Response } from "express";
import { Prisma, ProductStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { NotFoundError } from "@/lib/errors";
import { requireTenant } from "@/lib/tenant";
import { slugify } from "@/lib/slug";
import { buildPage, cursorArgs, cursorPaginationSchema } from "@/shared/pagination";
import { PERMISSIONS } from "@/shared/permissions";

/**
 * Catalogue read + write.
 *
 * Reads are deliberately anonymous-friendly (the storefront must be crawlable),
 * so the tenant comes from the resolved store rather than from a token.
 */

/* ── Schemas ────────────────────────────────────────────────────────────── */

export const listProductsSchema = cursorPaginationSchema.extend({
  categoryId: z.string().uuid().optional(),
  brandId: z.string().uuid().optional(),
  // Rupees at the API boundary, paise internally — clients should never have to
  // think in paise, and the conversion belongs in exactly one place.
  minPrice: z.coerce.number().int().nonnegative().optional(),
  maxPrice: z.coerce.number().int().positive().optional(),
  inStock: z.coerce.boolean().optional(),
  search: z.string().trim().min(1).max(120).optional(),
  sort: z.enum(["relevance", "price_asc", "price_desc", "newest", "rating"]).default("relevance"),
});

export const productParamsSchema = z.object({ slug: z.string().min(1).max(200) });

export const createProductSchema = z.object({
  name: z.string().min(1).max(240).trim(),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must be lowercase-hyphenated"),
  categoryId: z.string().uuid(),
  brandId: z.string().uuid().optional(),
  taxRateId: z.string().uuid().optional(),
  hsnCode: z.string().regex(/^\d{4,8}$/).optional(),
  shortDescription: z.string().max(500).optional(),
  description: z.string().max(20000).optional(),
  status: z.nativeEnum(ProductStatus).default(ProductStatus.DRAFT),
  variants: z
    .array(
      z.object({
        sku: z.string().min(1).max(64).trim(),
        name: z.string().min(1).max(160),
        // Paise. Explicitly documented so nobody sends rupees.
        costPrice: z.number().int().nonnegative(),
        mrp: z.number().int().positive(),
        sellingPrice: z.number().int().positive(),
        unit: z.string(),
        conversionFactor: z.number().positive().default(1),
        minOrderQuantity: z.number().positive().default(1),
        barcode: z.string().max(64).optional(),
      }),
    )
    .min(1, "A product needs at least one variant"),
});

/* ── Handlers ───────────────────────────────────────────────────────────── */

const PRODUCT_CARD_SELECT = {
  id: true, name: true, slug: true, shortDescription: true,
  ratingAverage: true, ratingCount: true, status: true,
  brand: { select: { id: true, name: true, slug: true } },
  category: { select: { id: true, name: true, slug: true } },
  images: { where: { isPrimary: true }, take: 1, select: { url: true, altText: true, blurDataUrl: true } },
  variants: {
    where: { isActive: true, deletedAt: null },
    orderBy: [{ isDefault: "desc" as const }, { sellingPrice: "asc" as const }],
    take: 1,
    select: {
      id: true, sku: true, sellingPrice: true, mrp: true, unit: true,
      stockItems: { select: { quantity: true, reserved: true } },
    },
  },
} satisfies Prisma.ProductSelect;

export async function listProducts(req: Request, res: Response): Promise<void> {
  const q = req.query as unknown as z.infer<typeof listProductsSchema>;
  const tenantId = requireTenant(req);

  const where: Prisma.ProductWhereInput = {
    tenantId,
    deletedAt: null,
    status: ProductStatus.ACTIVE,
    ...(q.categoryId ? { categoryId: q.categoryId } : {}),
    ...(q.brandId ? { brandId: q.brandId } : {}),
    ...(q.search
      ? {
          OR: [
            { name: { contains: q.search, mode: "insensitive" } },
            { searchKeywords: { has: q.search.toLowerCase() } },
            { variants: { some: { sku: { contains: q.search, mode: "insensitive" } } } },
          ],
        }
      : {}),
    ...(q.minPrice !== undefined || q.maxPrice !== undefined
      ? {
          variants: {
            some: {
              isActive: true,
              sellingPrice: {
                ...(q.minPrice !== undefined ? { gte: q.minPrice * 100 } : {}),
                ...(q.maxPrice !== undefined ? { lte: q.maxPrice * 100 } : {}),
              },
            },
          },
        }
      : {}),
    ...(q.inStock
      ? { variants: { some: { isActive: true, stockItems: { some: { quantity: { gt: 0 } } } } } }
      : {}),
  };

  const orderBy = ORDER_BY[q.sort];

  const rows = await prisma.product.findMany({
    where,
    orderBy,
    select: PRODUCT_CARD_SELECT,
    ...cursorArgs(q.cursor, q.limit),
  });

  const page = buildPage(rows, q.limit);
  res.json({ ...page, data: page.data.map(toProductCard) });
}

const ORDER_BY: Record<string, Prisma.ProductOrderByWithRelationInput[]> = {
  relevance: [{ isFeatured: "desc" }, { soldCount: "desc" }, { id: "asc" }],
  newest: [{ createdAt: "desc" }, { id: "asc" }],
  rating: [{ ratingAverage: "desc" }, { ratingCount: "desc" }, { id: "asc" }],
  // Price sorting on the product row is an approximation: the true key lives on
  // the variant. Ordering by createdAt keeps the cursor stable; true price sort
  // needs a denormalised minSellingPrice column (Phase 4).
  price_asc: [{ createdAt: "desc" }, { id: "asc" }],
  price_desc: [{ createdAt: "desc" }, { id: "asc" }],
};

function toProductCard(p: Prisma.ProductGetPayload<{ select: typeof PRODUCT_CARD_SELECT }>) {
  const variant = p.variants[0];
  const available = (variant?.stockItems ?? []).reduce(
    (acc, s) => acc.plus(s.quantity.minus(s.reserved)),
    new Prisma.Decimal(0),
  );

  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    shortDescription: p.shortDescription,
    brand: p.brand,
    category: p.category,
    image: p.images[0] ?? null,
    rating: { average: p.ratingAverage.toNumber(), count: p.ratingCount },
    price: variant
      ? { sellingPrice: variant.sellingPrice, mrp: variant.mrp, unit: variant.unit }
      : null,
    defaultVariantId: variant?.id ?? null,
    // Exposed as a boolean, not a number: publishing exact stock levels to an
    // anonymous storefront leaks commercially sensitive information to
    // competitors, and the customer only needs to know whether they can buy.
    inStock: available.greaterThan(0),
  };
}

export async function getProductBySlug(req: Request, res: Response): Promise<void> {
  const { slug } = req.params as z.infer<typeof productParamsSchema>;
  const tenantId = requireTenant(req);

  const product = await prisma.product.findFirst({
    where: { tenantId, slug, deletedAt: null, status: ProductStatus.ACTIVE },
    include: {
      brand: true,
      category: true,
      taxRate: { select: { ratePercent: true, cessPercent: true } },
      images: { orderBy: { sortOrder: "asc" } },
      specifications: { orderBy: { sortOrder: "asc" } },
      variants: {
        where: { isActive: true, deletedAt: null },
        orderBy: [{ isDefault: "desc" }, { sortOrder: "asc" }],
        include: { stockItems: { select: { quantity: true, reserved: true, warehouseId: true } } },
      },
    },
  });

  if (!product) throw new NotFoundError("Product");

  // Fire-and-forget: a failed analytics increment must never fail the page.
  void prisma.product
    .update({ where: { id: product.id }, data: { viewCount: { increment: 1 } } })
    .catch(() => undefined);

  res.json({
    ...product,
    ratingAverage: product.ratingAverage.toNumber(),
    variants: product.variants.map((v) => {
      const available = v.stockItems.reduce(
        (acc, s) => acc.plus(s.quantity.minus(s.reserved)),
        new Prisma.Decimal(0),
      );
      const { stockItems, ...rest } = v;
      return { ...rest, inStock: available.greaterThan(0), availableQuantity: available.toString() };
    }),
  });
}

export async function createProduct(req: Request, res: Response): Promise<void> {
  const tenantId = requireTenant(req);
  const input = req.body as z.infer<typeof createProductSchema>;

  const product = await prisma.product.create({
    data: {
      tenantId,
      name: input.name,
      slug: input.slug,
      categoryId: input.categoryId,
      brandId: input.brandId ?? null,
      taxRateId: input.taxRateId ?? null,
      hsnCode: input.hsnCode ?? null,
      shortDescription: input.shortDescription ?? null,
      description: input.description ?? null,
      status: input.status,
      variants: {
        create: input.variants.map((v, i) => ({
          tenantId,
          sku: v.sku,
          name: v.name,
          costPrice: v.costPrice,
          mrp: v.mrp,
          sellingPrice: v.sellingPrice,
          unit: v.unit as never,
          conversionFactor: new Prisma.Decimal(v.conversionFactor),
          minOrderQuantity: new Prisma.Decimal(v.minOrderQuantity),
          barcode: v.barcode ?? null,
          isDefault: i === 0,
          sortOrder: i,
        })),
      },
    },
    include: { variants: true },
  });

  res.status(201).json(product);
}

export async function listCategories(req: Request, res: Response): Promise<void> {
  const tenantId = requireTenant(req);
  const categories = await prisma.category.findMany({
    where: { tenantId, isActive: true, deletedAt: null },
    orderBy: [{ depth: "asc" }, { sortOrder: "asc" }],
    select: {
      id: true, name: true, slug: true, imageUrl: true, iconName: true,
      parentId: true, depth: true, path: true,
      _count: { select: { products: true } },
    },
  });
  res.json({ data: categories });
}

export async function listBrands(req: Request, res: Response): Promise<void> {
  const tenantId = requireTenant(req);
  // Storefront reads only ever see active brands with the small public shape.
  // A caller with BRAND_WRITE (the admin brands page) needs the full row,
  // inactive brands included, so they can be re-enabled after a soft delete.
  const isAdmin = req.auth?.permissions.has(PERMISSIONS.BRAND_WRITE) ?? false;

  const brands = await prisma.brand.findMany({
    where: { tenantId, deletedAt: null, ...(isAdmin ? {} : { isActive: true }) },
    orderBy: [{ isFeatured: "desc" }, { sortOrder: "asc" }, { name: "asc" }],
    select: isAdmin
      ? {
          id: true, name: true, slug: true, logoUrl: true, description: true,
          website: true, isActive: true, isFeatured: true, sortOrder: true,
        }
      : { id: true, name: true, slug: true, logoUrl: true },
  });
  res.json({ data: brands });
}

/* ── Brand admin CRUD ───────────────────────────────────────────────────── */

export const createBrandSchema = z.object({
  name: z.string().trim().min(1).max(80),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug must be lowercase-hyphenated").optional(),
  logoUrl: z.string().url().optional(),
  description: z.string().max(2000).optional(),
  website: z.string().url().optional(),
  isActive: z.boolean().default(true),
  isFeatured: z.boolean().default(false),
  sortOrder: z.number().int().default(0),
});

export const updateBrandSchema = createBrandSchema.partial();

export const brandParamsSchema = z.object({ id: z.string().uuid() });

export async function createBrand(req: Request, res: Response): Promise<void> {
  const tenantId = requireTenant(req);
  const input = req.body as z.infer<typeof createBrandSchema>;

  const brand = await prisma.brand.create({
    data: {
      tenantId,
      name: input.name,
      slug: input.slug ?? slugify(input.name),
      logoUrl: input.logoUrl ?? null,
      description: input.description ?? null,
      website: input.website ?? null,
      isActive: input.isActive,
      isFeatured: input.isFeatured,
      sortOrder: input.sortOrder,
    },
  });

  res.status(201).json(brand);
}

export async function updateBrand(req: Request, res: Response): Promise<void> {
  const tenantId = requireTenant(req);
  const { id } = req.params as z.infer<typeof brandParamsSchema>;
  const input = req.body as z.infer<typeof updateBrandSchema>;

  const existing = await prisma.brand.findFirst({ where: { id, tenantId, deletedAt: null } });
  if (!existing) throw new NotFoundError("Brand");

  const brand = await prisma.brand.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.slug !== undefined ? { slug: input.slug } : {}),
      ...(input.logoUrl !== undefined ? { logoUrl: input.logoUrl } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.website !== undefined ? { website: input.website } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      ...(input.isFeatured !== undefined ? { isFeatured: input.isFeatured } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
    },
  });

  res.json(brand);
}

/** Soft delete, matching how listBrands filters (`isActive: true, deletedAt: null`). */
export async function deleteBrand(req: Request, res: Response): Promise<void> {
  const tenantId = requireTenant(req);
  const { id } = req.params as z.infer<typeof brandParamsSchema>;

  const existing = await prisma.brand.findFirst({ where: { id, tenantId, deletedAt: null } });
  if (!existing) throw new NotFoundError("Brand");

  await prisma.brand.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });

  res.status(204).send();
}
