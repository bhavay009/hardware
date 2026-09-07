/**
 * Development seed — one tenant, enough catalogue and stock to exercise the
 * full order path end to end.
 *
 * Idempotent: safe to run repeatedly against the same database.
 */
import { PrismaClient, PlanTier, ProductStatus, StockMovementType, UnitOfMeasure } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const plan = await prisma.plan.upsert({
    where: { tier: PlanTier.GROWTH },
    update: {},
    create: {
      tier: PlanTier.GROWTH,
      name: "Growth",
      priceMonthly: 499900,
      priceYearly: 4999000,
      maxProducts: 10000,
      maxOrders: 5000,
      maxUsers: 15,
      maxWarehouses: 5,
      maxStorageMb: 20480,
      aiCredits: 5000,
      features: { customDomain: true, whatsapp: true, aiQuotes: true },
    },
  });

  const tenant = await prisma.tenant.upsert({
    where: { slug: "agarwal-hardware" },
    update: {},
    create: {
      slug: "agarwal-hardware",
      name: "Agarwal Hardware & Cement",
      legalName: "Agarwal Hardware & Cement Pvt Ltd",
      email: "owner@agarwalhardware.in",
      phone: "9876543210",
      gstin: "08ABCDE1234F1Z5",
      stateCode: "08", // Rajasthan — decides CGST/SGST vs IGST
      city: "Jaipur",
      state: "Rajasthan",
      pincode: "302001",
      settings: { create: { invoicePrefix: "INV", orderPrefix: "ORD" } },
      subscription: {
        create: {
          planId: plan.id,
          currentPeriodStart: new Date(),
          currentPeriodEnd: new Date(Date.now() + 30 * 864e5),
        },
      },
    },
  });

  const tenantId = tenant.id;

  const gst18 = await prisma.taxRate.upsert({
    where: { tenantId_name: { tenantId, name: "GST 18%" } },
    update: {},
    create: { tenantId, name: "GST 18%", ratePercent: 18, hsnCode: "6810", isDefault: true },
  });

  const category = await prisma.category.upsert({
    where: { tenantId_slug: { tenantId, slug: "cement" } },
    update: {},
    create: { tenantId, name: "Cement", slug: "cement", path: "cement" },
  });

  const brand = await prisma.brand.upsert({
    where: { tenantId_slug: { tenantId, slug: "ultratech" } },
    update: {},
    create: { tenantId, name: "UltraTech", slug: "ultratech" },
  });

  const warehouse = await prisma.warehouse.upsert({
    where: { tenantId_code: { tenantId, code: "MAIN" } },
    update: {},
    create: { tenantId, name: "Main Godown", code: "MAIN", isDefault: true, stateCode: "08" },
  });

  const existing = await prisma.product.findFirst({
    where: { tenantId, slug: "ultratech-ppc-cement" },
    include: { variants: true },
  });

  const product =
    existing ??
    (await prisma.product.create({
      data: {
        tenantId,
        name: "UltraTech PPC Cement",
        slug: "ultratech-ppc-cement",
        categoryId: category.id,
        brandId: brand.id,
        taxRateId: gst18.id,
        hsnCode: "25232930",
        status: ProductStatus.ACTIVE,
        shortDescription: "Portland Pozzolana Cement, 50 kg bag",
        variants: {
          create: {
            tenantId,
            sku: "CEM-UT-PPC-50",
            name: "50 kg bag",
            costPrice: 35000,
            mrp: 45000,
            sellingPrice: 39500,
            unit: UnitOfMeasure.BAG,
            isDefault: true,
          },
        },
      },
      include: { variants: true },
    }));

  const variant = product.variants[0]!;

  // Seed stock through the ledger, not around it. Inserting a stock_items row
  // directly would leave SUM(stock_movements) != stock_items.quantity, i.e. the
  // seeded database would violate the system's core invariant from birth.
  const existingStock = await prisma.stockItem.findFirst({
    where: { tenantId, variantId: variant.id, warehouseId: warehouse.id },
  });

  if (!existingStock) {
    await prisma.$transaction(async (tx) => {
      const item = await tx.stockItem.create({
        data: { tenantId, variantId: variant.id, warehouseId: warehouse.id, quantity: 1000 },
      });
      await tx.stockMovement.create({
        data: {
          tenantId,
          variantId: variant.id,
          warehouseId: warehouse.id,
          type: StockMovementType.OPENING_BALANCE,
          quantity: 1000,
          balanceAfter: item.quantity,
          unitCost: variant.costPrice,
          referenceType: "SEED",
          notes: "Opening balance",
        },
      });
    });
  }

  console.log(JSON.stringify({ tenantId, variantId: variant.id, warehouseId: warehouse.id }, null, 2));
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
