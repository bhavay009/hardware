import type { Prisma } from "@prisma/client";
import type { PrismaTx } from "@/lib/prisma";
import { getContext } from "@/lib/context";
import { logger } from "@/lib/logger";

/**
 * Append-only audit trail for every mutation of money, stock or permissions.
 *
 * Deliberately takes the transaction client: an audit row that commits while
 * the change it describes rolls back is worse than no audit row at all.
 */
export interface AuditInput {
  tenantId: string;
  membershipId?: string | null;
  action: string;            // e.g. "order.cancelled", "stock.adjusted"
  entityType: string;
  entityId?: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
}

export async function writeAuditLog(tx: PrismaTx, input: AuditInput): Promise<void> {
  const ctx = getContext();
  try {
    await tx.auditLog.create({
      data: {
        tenantId: input.tenantId,
        membershipId: input.membershipId ?? ctx?.membershipId ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        before: (input.before ?? undefined) as Prisma.InputJsonValue | undefined,
        after: (input.after ?? undefined) as Prisma.InputJsonValue | undefined,
        ipAddress: ctx?.ip ?? null,
        userAgent: ctx?.userAgent ?? null,
        requestId: ctx?.requestId ?? null,
      },
    });
  } catch (err) {
    // Never let audit failure break the business operation it describes — but
    // make the gap extremely visible.
    logger.error({ err, action: input.action, entityId: input.entityId }, "AUDIT WRITE FAILED");
  }
}

/** Only the changed fields, so the table stays usable at volume. */
export function diff<T extends Record<string, unknown>>(
  before: T,
  after: Partial<T>,
): { before: Partial<T>; after: Partial<T> } {
  const b: Partial<T> = {};
  const a: Partial<T> = {};
  for (const key of Object.keys(after) as Array<keyof T>) {
    if (before[key] !== after[key]) {
      b[key] = before[key];
      a[key] = after[key];
    }
  }
  return { before: b, after: a };
}
