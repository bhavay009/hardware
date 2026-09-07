import type { Request } from "express";
import { UnauthorizedError } from "@/lib/errors";

/**
 * Tenant for public/anonymous-friendly endpoints.
 *
 * Storefront reads (and the odd storefront write, like a quote request) are
 * anonymous, so the tenant comes from the resolved store (subdomain/custom
 * domain, set by the tenant middleware, forwarded here as `x-tenant-id`) with
 * the authenticated token as a fallback for staff calling the same route.
 */
export function requireTenant(req: Request): string {
  const tenantId = req.auth?.tenantId ?? (req.headers["x-tenant-id"] as string | undefined);
  if (!tenantId) throw new UnauthorizedError("Store could not be resolved");
  return tenantId;
}
