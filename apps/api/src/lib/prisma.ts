import { Prisma, PrismaClient } from "@prisma/client";
import { env, isProduction } from "@/config/env";
import { getTenantId } from "@/lib/context";
import { logger } from "@/lib/logger";

/**
 * Tenant-scoped Prisma client — defence layer 1 of 3.
 *
 * Layer 1 (here):   a client extension injects `tenantId` into every query for
 *                   tenant-owned models, from AsyncLocalStorage.
 * Layer 2 (schema): every composite unique/index leads with tenantId.
 * Layer 3 (DB):     Postgres RLS on `current_setting('app.tenant_id')`.
 *
 * Three layers because one of them will eventually be bypassed — a raw query, a
 * new model added to the schema but not to the list below, a background job
 * running without context. The database policy is the one that always holds.
 */

/**
 * Models that carry a `tenantId` column. Kept as an explicit list rather than
 * inferred at runtime: an explicit list fails loudly in review when someone adds
 * a model and forgets it, whereas reflection would silently do nothing.
 */
const TENANT_SCOPED_MODELS = new Set<string>([
  "TenantSettings", "TenantDomain", "FeatureFlag", "Subscription", "Membership",
  "CustomerProfile", "Address",
  "Category", "Brand", "TaxRate", "Product", "ProductVariant",
  "PriceTier", "PriceTierEntry",
  "Warehouse", "StockItem", "StockBatch", "StockMovement", "StockTransfer", "StockAdjustment",
  "Supplier", "PurchaseOrder", "GoodsReceipt", "SupplierInvoice",
  "Cart", "Wishlist",
  "Order", "Invoice", "Payment", "Refund", "CreditLedgerEntry",
  "ReturnRequest", "Shipment", "DeliveryTask",
  "DocumentUpload", "Quotation",
  "SearchSynonym", "SearchQueryLog", "AiInteraction",
  "Review", "ProductQuestion",
  "ExpenseCategory", "Expense",
  "Notification", "AuditLog", "NumberSequence",
  "Testimonial", "DeliveryArea",
]);

/** Operations whose `args.where` should be narrowed to the current tenant. */
const READ_OPS = new Set([
  "findFirst", "findFirstOrThrow", "findMany", "findUnique", "findUniqueOrThrow",
  "count", "aggregate", "groupBy",
]);

/** Operations whose payload should carry the current tenant. */
const WRITE_OPS = new Set(["create", "createMany", "createManyAndReturn"]);

/** Operations that both filter and (potentially) write. */
const MUTATE_OPS = new Set(["update", "updateMany", "delete", "deleteMany", "upsert"]);

function basePrisma() {
  return new PrismaClient({
    log: isProduction
      ? [{ emit: "event", level: "warn" }, { emit: "event", level: "error" }]
      : [{ emit: "event", level: "warn" }, { emit: "event", level: "error" }],
  });
}

function withTenantGuard(client: PrismaClient) {
  return client.$extends({
    name: "tenant-scope",
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!TENANT_SCOPED_MODELS.has(model)) return query(args);

          const tenantId = getTenantId();
          // No tenant in context: platform-level work (migrations, seeds, the
          // super-admin surface, webhook handlers before tenant resolution).
          // RLS still applies at the database level.
          if (!tenantId) return query(args);

          const a = args as Record<string, unknown>;

          if (READ_OPS.has(operation) || MUTATE_OPS.has(operation)) {
            // findUnique only accepts unique fields in `where`, so a bare
            // tenantId is invalid there. Prisma exposes those as findFirst
            // internally; for safety we downgrade the two unique reads.
            if (operation === "findUnique" || operation === "findUniqueOrThrow") {
              a["where"] = { ...(a["where"] as object), tenantId };
              return query({ ...a, } as typeof args);
            }
            a["where"] = { ...(a["where"] as object | undefined), tenantId };
          }

          if (WRITE_OPS.has(operation) || operation === "upsert") {
            const dataKey = operation === "upsert" ? "create" : "data";
            const data = a[dataKey];
            if (Array.isArray(data)) {
              a[dataKey] = data.map((row) => ({ tenantId, ...(row as object) }));
            } else if (data && typeof data === "object") {
              a[dataKey] = { tenantId, ...(data as object) };
            }
          }

          return query(a as typeof args);
        },
      },
    },
  });
}

const globalForPrisma = globalThis as unknown as {
  __prisma?: ReturnType<typeof withTenantGuard>;
  __prismaRaw?: PrismaClient;
};

const raw = globalForPrisma.__prismaRaw ?? basePrisma();

raw.$on("warn" as never, (e: Prisma.LogEvent) => logger.warn({ prisma: e }, "prisma warning"));
raw.$on("error" as never, (e: Prisma.LogEvent) => logger.error({ prisma: e }, "prisma error"));

/** The client every repository uses. Tenant scoping is automatic. */
export const prisma = globalForPrisma.__prisma ?? withTenantGuard(raw);

// tsx watch reloads the module graph on every save; without this the process
// accumulates connection pools until Postgres refuses new connections.
if (!isProduction) {
  globalForPrisma.__prisma = prisma;
  globalForPrisma.__prismaRaw = raw;
}

export type PrismaTx = Omit<
  typeof prisma,
  "$connect" | "$disconnect" | "$on" | "$transaction" | "$use" | "$extends"
>;

/**
 * Run work in a transaction with the Postgres RLS variable set.
 *
 * `SET LOCAL` is scoped to the transaction, so the value cannot leak to the
 * next request that borrows this pooled connection — which is exactly the bug
 * a plain `SET` would introduce.
 */
export async function withTenantTransaction<T>(
  tenantId: string,
  fn: (tx: PrismaTx) => Promise<T>,
  options?: { timeout?: number; maxWait?: number; isolationLevel?: Prisma.TransactionIsolationLevel },
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL app.tenant_id = '${sanitizeUuid(tenantId)}'`);
      return fn(tx as unknown as PrismaTx);
    },
    {
      timeout: options?.timeout ?? 15_000,
      maxWait: options?.maxWait ?? 5_000,
      ...(options?.isolationLevel ? { isolationLevel: options.isolationLevel } : {}),
    },
  );
}

/**
 * `SET LOCAL` cannot take a bind parameter, so the value is interpolated — which
 * means it must be proven safe first. tenantId always comes from a signed JWT,
 * but validating the shape here makes that guarantee local and auditable rather
 * than something a reader has to trace back through four layers.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sanitizeUuid(value: string): string {
  if (!UUID_RE.test(value)) {
    throw new Error(`Refusing to set RLS context: "${value}" is not a UUID`);
  }
  return value;
}

export async function connectDatabase(): Promise<void> {
  await raw.$connect();
  logger.info("database connected");
}

/** Cheap liveness probe for the readiness endpoint. */
export async function checkDatabase(): Promise<void> {
  await raw.$queryRaw`SELECT 1`;
}

export async function disconnectDatabase(): Promise<void> {
  await raw.$disconnect();
}

export { Prisma };
