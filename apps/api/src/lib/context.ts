import { AsyncLocalStorage } from "node:async_hooks";
import type { UserRole } from "@prisma/client";

/**
 * Per-request context, carried implicitly through the call stack.
 *
 * This is what lets the Prisma extension inject `tenantId` without every
 * repository method taking it as a parameter — and, more importantly, without
 * anyone being able to *forget* to pass it. Threading tenantId by hand through
 * six layers is how cross-tenant leaks happen.
 */
export interface RequestContext {
  requestId: string;
  tenantId?: string;
  userId?: string;
  membershipId?: string;
  role?: UserRole;
  permissions: ReadonlySet<string>;
  ip?: string;
  userAgent?: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

export function runWithContext<T>(ctx: RequestContext, fn: () => T): T {
  return storage.run(ctx, fn);
}

export function getContext(): RequestContext | undefined {
  return storage.getStore();
}

/**
 * Tenant id for the current request, or undefined for unauthenticated and
 * platform-level calls. Callers that *require* a tenant use requireTenantId().
 */
export function getTenantId(): string | undefined {
  return storage.getStore()?.tenantId;
}

export function requireContext(): RequestContext {
  const ctx = storage.getStore();
  if (!ctx) {
    throw new Error(
      "No request context. Code paths outside the HTTP lifecycle (jobs, workers) must wrap execution in runWithContext().",
    );
  }
  return ctx;
}
