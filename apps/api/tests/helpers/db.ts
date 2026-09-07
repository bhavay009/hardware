import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  MembershipStatus,
  PrismaClient,
  ProductStatus,
  StockMovementType,
  UnitOfMeasure,
  UserRole,
} from "@prisma/client";
import { hashPassword } from "@/lib/password";

/**
 * Integration-test database helpers.
 *
 * Uses a **separate `hardware_erp_test` database**, created and migrated once
 * per run. Sharing the dev database would mean a test truncation wipes whatever
 * you were looking at, which is the fastest way to make people stop running
 * tests.
 */

export const prisma = new PrismaClient();

const TEST_DB = "hardware_erp_test";

/**
 * Create and migrate the test database if it does not exist.
 *
 * pgvector is unavailable on this machine's PG15, so the `vector` column is
 * swapped for `bytea` — nothing under test touches it. The swap is local to the
 * test schema and never reaches a migration file.
 */
export function ensureTestDatabase(): void {
  const admin = process.env.DATABASE_URL!.replace(/\/[^/]+$/, "/postgres");

  execSync(`psql "${admin}" -tAc "SELECT 1 FROM pg_database WHERE datname='${TEST_DB}'" | grep -q 1 || psql "${admin}" -c "CREATE DATABASE ${TEST_DB}"`, {
    stdio: "pipe",
    shell: "/bin/bash",
  });

  const alreadyMigrated = execSync(
    `psql "${process.env.DATABASE_URL}" -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'"`,
    { encoding: "utf8" },
  ).trim();

  if (Number(alreadyMigrated) > 50) return;

  // fileURLToPath, not .pathname: a directory name containing a space arrives
  // percent-encoded ("hardware%20website") and the CLI cannot find the file.
  const schemaPath = fileURLToPath(
    new URL("../../../../packages/db/prisma/schema.prisma", import.meta.url),
  );
  const sql = execSync(
    `npx prisma migrate diff --from-empty --to-schema-datamodel "${schemaPath}" --script`,
    { encoding: "utf8", env: { ...process.env }, maxBuffer: 10 * 1024 * 1024 },
  )
    .replace(/^CREATE EXTENSION IF NOT EXISTS "vector";$/m, "-- pgvector unavailable in test env")
    .replace(/vector\(1536\)/g, "bytea");

  execSync(`psql "${process.env.DATABASE_URL}" -v ON_ERROR_STOP=1 -q -f -`, {
    input: sql,
    stdio: ["pipe", "pipe", "pipe"],
  });
}

/**
 * Wipe every table between tests.
 *
 * TRUNCATE ... CASCADE rather than deleting per-model: it is one statement, it
 * ignores foreign-key ordering, and `RESTART IDENTITY` resets the sequences so
 * generated document numbers start from 1 in every test. Without that reset,
 * assertions on "INV/2026-27/00001" would pass in isolation and fail in a suite.
 */
export async function resetDatabase(): Promise<void> {
  const tables = await prisma.$queryRaw<Array<{ tablename: string }>>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename NOT LIKE '_prisma%'
  `;
  if (tables.length === 0) return;

  const list = tables.map((t) => `"public"."${t.tablename}"`).join(", ");
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
  worldCounter = 0;
}

/* ── Fixtures ───────────────────────────────────────────────────────────── */

export interface TestWorld {
  tenantId: string;
  warehouseId: string;
  variantId: string;
  productId: string;
  categoryId: string;
  taxRateId: string;
  adminUser: { userId: string; membershipId: string; email: string; password: string };
  customerUser: { userId: string; membershipId: string; email: string; password: string };
  addressId: string;
}

const PASSWORD = "correct-horse-battery-staple";

/**
 * Per-world suffix.
 *
 * `User.email` is globally unique *by design* — a User is one identity across
 * every shop on the platform, and Membership is what binds them to a tenant. So
 * seeding two worlds in one test needs distinct emails, not just distinct
 * tenants. `Date.now()` alone is not enough: two seeds in the same millisecond
 * collide, which fails intermittently and looks like a tenant-isolation bug.
 */
let worldCounter = 0;

/**
 * A complete, minimal shop: one tenant in Rajasthan (state 08), one cement SKU
 * with 1000 bags of opening stock, an admin and a customer with an address.
 *
 * Stock is seeded **through the ledger** — an opening-balance movement, not a
 * bare row insert — so the invariant `SUM(movements) == stock_items.quantity`
 * holds from the first assertion.
 */
export async function seedWorld(overrides?: { sellerStateCode?: string }): Promise<TestWorld> {
  const passwordHash = await hashPassword(PASSWORD);
  const n = ++worldCounter;
  const adminEmail = `admin${n}@test.in`;
  const customerEmail = `cust${n}@test.in`;

  const tenant = await prisma.tenant.create({
    data: {
      slug: `test-shop-${n}`,
      name: "Test Hardware",
      email: "shop@test.in",
      phone: "9876500000",
      gstin: "08ABCDE1234F1Z5",
      stateCode: overrides?.sellerStateCode ?? "08",
      settings: { create: { invoicePrefix: "INV", orderPrefix: "ORD" } },
    },
  });

  const [category, taxRate, warehouse] = await Promise.all([
    prisma.category.create({
      data: { tenantId: tenant.id, name: "Cement", slug: "cement", path: "cement" },
    }),
    prisma.taxRate.create({
      data: { tenantId: tenant.id, name: "GST 18%", ratePercent: 18, isDefault: true },
    }),
    prisma.warehouse.create({
      data: { tenantId: tenant.id, name: "Main", code: "MAIN", isDefault: true, stateCode: "08" },
    }),
  ]);

  const product = await prisma.product.create({
    data: {
      tenantId: tenant.id,
      name: "UltraTech PPC Cement",
      slug: "ultratech-ppc-cement",
      categoryId: category.id,
      taxRateId: taxRate.id,
      hsnCode: "25232930",
      status: ProductStatus.ACTIVE,
      variants: {
        create: {
          tenantId: tenant.id,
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
  });

  const variant = product.variants[0]!;

  await prisma.$transaction(async (tx) => {
    const item = await tx.stockItem.create({
      data: {
        tenantId: tenant.id,
        variantId: variant.id,
        warehouseId: warehouse.id,
        quantity: 1000,
      },
    });
    await tx.stockMovement.create({
      data: {
        tenantId: tenant.id,
        variantId: variant.id,
        warehouseId: warehouse.id,
        type: StockMovementType.OPENING_BALANCE,
        quantity: 1000,
        balanceAfter: item.quantity,
        unitCost: variant.costPrice,
        referenceType: "TEST_SEED",
      },
    });
  });

  const adminUser = await createUser(tenant.id, adminEmail, passwordHash, UserRole.ADMIN);
  const customerUser = await createUser(tenant.id, customerEmail, passwordHash, UserRole.CUSTOMER, true);

  const address = await prisma.address.create({
    data: {
      tenantId: tenant.id,
      membershipId: customerUser.membershipId,
      contactName: "Rakesh",
      contactPhone: "9876543210",
      line1: "Site 4",
      city: "Jaipur",
      state: "Rajasthan",
      stateCode: "08",
      pincode: "302001",
      isDefault: true,
    },
  });

  return {
    tenantId: tenant.id,
    warehouseId: warehouse.id,
    variantId: variant.id,
    productId: product.id,
    categoryId: category.id,
    taxRateId: taxRate.id,
    adminUser: { ...adminUser, email: adminEmail, password: PASSWORD },
    customerUser: { ...customerUser, email: customerEmail, password: PASSWORD },
    addressId: address.id,
  };
}

async function createUser(
  tenantId: string,
  email: string,
  passwordHash: string,
  role: UserRole,
  withProfile = false,
) {
  const n = worldCounter;
  const user = await prisma.user.create({
    data: { email, passwordHash, firstName: email.split("@")[0]! },
  });

  const membership = await prisma.membership.create({
    data: {
      userId: user.id,
      tenantId,
      role,
      status: MembershipStatus.ACTIVE,
      joinedAt: new Date(),
    },
  });

  if (withProfile) {
    await prisma.customerProfile.create({
      data: { tenantId, membershipId: membership.id, code: `CUST-${n}` },
    });
  }

  return { userId: user.id, membershipId: membership.id };
}

/** Current cached quantity and the ledger sum, for invariant assertions. */
export async function stockState(variantId: string) {
  const rows = await prisma.$queryRaw<Array<{ cached: string; ledger: string; reserved: string }>>`
    SELECT si.quantity::text AS cached,
           si.reserved::text AS reserved,
           COALESCE((SELECT SUM(quantity) FROM stock_movements WHERE "variantId" = si."variantId"), 0)::text AS ledger
    FROM stock_items si WHERE si."variantId" = ${variantId}::uuid
  `;
  const row = rows[0];
  return {
    cached: Number(row?.cached ?? 0),
    ledger: Number(row?.ledger ?? 0),
    reserved: Number(row?.reserved ?? 0),
  };
}
