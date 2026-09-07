import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { runWithContext } from "@/lib/context";
import { randomUUID } from "node:crypto";
import { expireStaleReservations } from "@/modules/order/order.service";
import { pruneExpiredTokens } from "@/modules/auth/auth.service";
import { reconcileStock } from "@/modules/inventory/stock.service";

/**
 * Scheduled jobs.
 *
 * Several of these have existed as service functions since Phase 3 but were
 * never actually invoked — most importantly `expireStaleReservations`, without
 * which an abandoned online checkout holds stock **forever**. On a shop with one
 * pallet of a fast-moving SKU that is not a theoretical problem; it is the
 * difference between selling the last twenty bags of cement and not.
 *
 * ## Why an in-process scheduler
 *
 * A separate worker service would be tidier, but it doubles the deploy surface
 * for four periodic functions. In-process with a distributed lock is the right
 * size for this system today; the jobs are plain service calls, so extracting
 * them into a worker later is a move, not a rewrite.
 *
 * ## Why an advisory lock
 *
 * Railway can run more than one instance. Without coordination every instance
 * runs every job — and two instances cancelling the same expired order race on
 * the same stock rows. `pg_try_advisory_lock` is non-blocking and automatically
 * released when the session ends, so a crashed instance cannot wedge the lock,
 * which is exactly the failure mode a lock *table* would have.
 */

interface Job {
  name: string;
  /** Advisory-lock key. Must be stable and unique across jobs. */
  lockId: number;
  intervalMs: number;
  run: () => Promise<string>;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const JOBS: Job[] = [
  {
    name: "expire-stale-reservations",
    lockId: 1001,
    // Reservations are held for ~30 minutes; sweeping every 5 keeps the worst
    // case close to the configured window without hammering the database.
    intervalMs: 5 * MINUTE,
    run: async () => {
      const tenants = await activeTenantIds();
      let cancelled = 0;
      for (const tenantId of tenants) {
        cancelled += await expireStaleReservations(tenantId);
      }
      return `released ${cancelled} expired reservation(s) across ${tenants.length} tenant(s)`;
    },
  },
  {
    name: "prune-expired-tokens",
    lockId: 1002,
    intervalMs: 6 * HOUR,
    run: async () => `pruned ${await pruneExpiredTokens(7)} refresh token(s)`,
  },
  {
    name: "reconcile-stock-ledger",
    lockId: 1003,
    // The invariant check from docs/04-database.md. A non-empty result is a bug,
    // not a warning — it means the cache and the ledger have diverged and
    // someone needs to look at it before the numbers are trusted.
    intervalMs: 12 * HOUR,
    run: async () => {
      const tenants = await activeTenantIds();
      let drifted = 0;
      for (const tenantId of tenants) {
        const rows = await reconcileStock(prisma as never, tenantId);
        if (rows.length > 0) {
          drifted += rows.length;
          logger.error(
            { tenantId, rows },
            "STOCK LEDGER DRIFT — cached quantity does not match movement sum",
          );
        }
      }
      return drifted === 0
        ? "ledger invariant holds for every tenant"
        : `${drifted} row(s) DRIFTED — see error logs`;
    },
  },
  {
    name: "refresh-customer-analytics",
    lockId: 1004,
    intervalMs: HOUR,
    run: async () => `refreshed ${await refreshCustomerAggregates()} customer aggregate(s)`,
  },
];

/* ── Runner ─────────────────────────────────────────────────────────────── */

const timers: NodeJS.Timeout[] = [];
let running = false;

export function startScheduler(): void {
  if (running) return;
  running = true;

  for (const job of JOBS) {
    // Stagger the first run so a cold start does not fire four jobs at once
    // while the instance is still taking its first traffic.
    const initialDelay = 30_000 + JOBS.indexOf(job) * 10_000;

    const timer = setTimeout(function schedule() {
      void execute(job).finally(() => {
        const next = setTimeout(schedule, job.intervalMs);
        next.unref();
        timers.push(next);
      });
    }, initialDelay);

    // unref so a pending timer never keeps the process alive during shutdown.
    timer.unref();
    timers.push(timer);
  }

  logger.info({ jobs: JOBS.map((j) => j.name) }, "scheduler started");
}

export function stopScheduler(): void {
  for (const t of timers) clearTimeout(t);
  timers.length = 0;
  running = false;
}

async function execute(job: Job): Promise<void> {
  const acquired = await tryLock(job.lockId);
  if (!acquired) {
    // Another instance is running it. Normal, not an error.
    logger.debug({ job: job.name }, "job skipped — lock held elsewhere");
    return;
  }

  const startedAt = Date.now();

  // Jobs run outside the HTTP lifecycle, so they need their own async context —
  // audit writes and the tenant-scoped Prisma client both read from it.
  await runWithContext({ requestId: randomUUID(), permissions: new Set() }, async () => {
    try {
      const summary = await job.run();
      logger.info({ job: job.name, ms: Date.now() - startedAt }, summary);
    } catch (err) {
      // A failing job must never take the process down — it runs again next tick.
      logger.error({ err, job: job.name }, "scheduled job failed");
    } finally {
      await releaseLock(job.lockId);
    }
  });
}

async function tryLock(key: number): Promise<boolean> {
  const rows = await prisma.$queryRaw<Array<{ locked: boolean }>>`
    SELECT pg_try_advisory_lock(${key}::bigint) AS locked
  `;
  return rows[0]?.locked ?? false;
}

async function releaseLock(key: number): Promise<void> {
  await prisma.$queryRaw`SELECT pg_advisory_unlock(${key}::bigint)`;
}

/* ── Job bodies that need a query ───────────────────────────────────────── */

async function activeTenantIds(): Promise<string[]> {
  const rows = await prisma.tenant.findMany({
    where: { deletedAt: null, status: { in: ["TRIAL", "ACTIVE", "PAST_DUE"] } },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

/**
 * Recompute the denormalised customer analytics the admin list sorts by.
 *
 * These are caches of facts the order table already holds; recomputing on a
 * schedule keeps the write path cheap and the numbers close enough for a
 * customer list. Anything that must be exact — outstanding balance — is
 * maintained transactionally instead.
 */
async function refreshCustomerAggregates(): Promise<number> {
  const result = await prisma.$executeRaw`
    UPDATE customer_profiles cp
    SET "totalOrders"       = agg.order_count,
        "lifetimeValue"     = agg.lifetime_value,
        "averageOrderValue" = agg.average_value,
        "firstOrderAt"      = agg.first_order,
        "lastOrderAt"       = agg.last_order
    FROM (
      SELECT m.id AS membership_id,
             COUNT(o.id)                          AS order_count,
             COALESCE(SUM(o."totalAmount"), 0)    AS lifetime_value,
             COALESCE(AVG(o."totalAmount"), 0)::int AS average_value,
             MIN(o."createdAt")                   AS first_order,
             MAX(o."createdAt")                   AS last_order
      FROM memberships m
      JOIN orders o
        ON o."membershipId" = m.id
       AND o."deletedAt" IS NULL
       AND o.status IN ('CONFIRMED','PACKED','DISPATCHED','DELIVERED')
      GROUP BY m.id
    ) agg
    WHERE cp."membershipId" = agg.membership_id
  `;
  return result;
}

/** Exposed so an operator can force a run from a console without waiting. */
export async function runJobNow(name: string): Promise<string> {
  const job = JOBS.find((j) => j.name === name);
  if (!job) throw new Error(`Unknown job: ${name}. Known: ${JOBS.map((j) => j.name).join(", ")}`);
  return job.run();
}

export const jobNames = JOBS.map((j) => j.name);
