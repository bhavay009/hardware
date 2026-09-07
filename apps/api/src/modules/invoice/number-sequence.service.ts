import type { PrismaTx } from "@/lib/prisma";

/**
 * Gapless document numbering, per tenant, per financial year.
 *
 * GST law does not tolerate gaps in an invoice series, which rules out the two
 * obvious implementations:
 *
 *   • A Postgres SEQUENCE — non-transactional by design. A rolled-back
 *     transaction burns the number and leaves a permanent hole.
 *   • MAX(number) + 1 — races under concurrency and produces duplicates.
 *
 * So: a counter row locked FOR UPDATE inside the caller's transaction. The lock
 * serialises number allocation, and because it participates in the same
 * transaction as the invoice, a rollback returns the number to the pool.
 *
 * This does serialise concurrent invoice creation per tenant, which is the
 * correct trade — a hardware shop issues tens of invoices a minute at most, and
 * correctness here is a legal requirement, not a preference.
 */

export type DocumentType =
  | "INVOICE" | "ORDER" | "QUOTATION" | "GRN" | "PURCHASE_ORDER"
  | "TRANSFER" | "ADJUSTMENT" | "RETURN" | "SHIPMENT" | "EXPENSE" | "CUSTOMER";

/**
 * Indian financial year, April–March.
 *
 * **Computed in the business timezone, not the server's.** `getMonth()` reads
 * local time, so on a UTC host an invoice raised at 00:30 IST on 1 April would
 * be dated 31 March UTC and land in the *previous* year's series — a gap in one
 * gapless sequence and a duplicate risk in the other, visible only once a year
 * and only at the boundary.
 *
 * The timezone is fixed to Asia/Kolkata because the financial year itself is an
 * Indian statutory concept; a tenant in another country would need a different
 * fiscal calendar entirely, not just a different offset.
 */
const FY_TIMEZONE = "Asia/Kolkata";

export function financialYear(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: FY_TIMEZONE,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);

  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value); // 1-12

  const startYear = month >= 4 ? year : year - 1;
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`;
}

interface SequenceRow {
  id: string;
  current_value: number;
  prefix: string;
  padding: number;
}

export async function nextDocumentNumber(
  tx: PrismaTx,
  tenantId: string,
  documentType: DocumentType,
  options?: { prefix?: string; padding?: number; date?: Date },
): Promise<string> {
  const fy = financialYear(options?.date);
  const prefix = options?.prefix ?? DEFAULT_PREFIX[documentType];
  const padding = options?.padding ?? 5;

  // Upsert-then-lock. The ON CONFLICT clause makes first-use of a series race
  // free; the FOR UPDATE on the following read serialises every subsequent
  // allocation.
  // Column identifiers are double-quoted: Prisma maps table names to snake_case
  // (@@map) but leaves columns camelCase, and Postgres folds unquoted
  // identifiers to lowercase.
  await tx.$executeRaw`
    INSERT INTO number_sequences (id, "tenantId", "documentType", "financialYear", prefix, "currentValue", padding, "updatedAt")
    VALUES (gen_random_uuid(), ${tenantId}::uuid, ${documentType}, ${fy}, ${prefix}, 0, ${padding}, NOW())
    ON CONFLICT ("tenantId", "documentType", "financialYear") DO NOTHING
  `;

  const rows = await tx.$queryRaw<SequenceRow[]>`
    SELECT id, "currentValue" AS current_value, prefix, padding
    FROM number_sequences
    WHERE "tenantId" = ${tenantId}::uuid
      AND "documentType" = ${documentType}
      AND "financialYear" = ${fy}
    FOR UPDATE
  `;

  const row = rows[0];
  if (!row) {
    // Only reachable if the row was deleted between the two statements.
    throw new Error(`Number sequence missing for ${documentType} ${fy}`);
  }

  const next = row.current_value + 1;

  await tx.$executeRaw`
    UPDATE number_sequences
    SET "currentValue" = ${next}, "updatedAt" = NOW()
    WHERE id = ${row.id}::uuid
  `;

  return format(row.prefix, fy, next, row.padding);
}

const DEFAULT_PREFIX: Record<DocumentType, string> = {
  INVOICE: "INV",
  ORDER: "ORD",
  QUOTATION: "QT",
  GRN: "GRN",
  PURCHASE_ORDER: "PO",
  TRANSFER: "TRF",
  ADJUSTMENT: "ADJ",
  RETURN: "RET",
  SHIPMENT: "SHP",
  EXPENSE: "EXP",
  CUSTOMER: "CUST",
};

/** e.g. INV/2026-27/00042 — series, year and sequence are all legible. */
function format(prefix: string, fy: string, value: number, padding: number): string {
  return `${prefix}/${fy}/${String(value).padStart(padding, "0")}`;
}
