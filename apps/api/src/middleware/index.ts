import { randomUUID } from "node:crypto";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import rateLimit, { type Store } from "express-rate-limit";
import RedisStore from "rate-limit-redis";
import { Prisma } from "@prisma/client";
import { ZodError, type ZodTypeAny } from "zod";
import { env, isProduction } from "@/config/env";
import { runWithContext, type RequestContext } from "@/lib/context";
import {
  AppError,
  ForbiddenError,
  TooManyRequestsError,
  UnauthorizedError,
  ValidationError,
} from "@/lib/errors";
import { logger } from "@/lib/logger";
import { verifyAccessToken } from "@/lib/tokens";
import { resolvePermissions, type Permission } from "@/shared/permissions";
import { getRedis } from "@/lib/redis";

/* ── Request context ────────────────────────────────────────────────────────
   Must be the first middleware: everything downstream — logging, tenant
   scoping, audit — reads from the context it establishes. */

export const requestContext: RequestHandler = (req, res, next) => {
  const requestId = (req.headers["x-request-id"] as string | undefined) ?? randomUUID();
  res.setHeader("x-request-id", requestId);

  const ctx: RequestContext = {
    requestId,
    permissions: new Set(),
    ip: req.ip,
    userAgent: req.get("user-agent"),
  };

  runWithContext(ctx, () => next());
};

/* ── Async handler ──────────────────────────────────────────────────────────
   Express 4 does not catch rejected promises from async handlers; without this
   wrapper a thrown error inside an async controller hangs the request instead
   of reaching the error middleware. */

export function asyncHandler<T extends RequestHandler>(fn: T): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/* ── Authentication ─────────────────────────────────────────────────────── */

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: {
        userId: string;
        tenantId: string;
        membershipId: string;
        role: import("@prisma/client").UserRole;
        permissions: Set<string>;
      };
    }
  }
}

function extractBearer(req: Request): string | undefined {
  const header = req.get("authorization");
  if (!header?.startsWith("Bearer ")) return undefined;
  return header.slice(7).trim() || undefined;
}

/**
 * Populates req.auth and the async context from a verified access token.
 * Permissions are recomputed from the role here rather than trusted blindly
 * from the token body, so a role's permission set can be changed by deploy
 * without waiting for every issued token to expire.
 */
export const authenticate: RequestHandler = (req, _res, next) => {
  const token = extractBearer(req);
  if (!token) throw new UnauthorizedError("Missing bearer token");

  const payload = verifyAccessToken(token);
  const permissions = resolvePermissions(payload.role, payload.perms);

  req.auth = {
    userId: payload.sub,
    tenantId: payload.tid,
    membershipId: payload.mid,
    role: payload.role,
    permissions,
  };

  const ctx: RequestContext = {
    requestId: (_res.getHeader("x-request-id") as string) ?? randomUUID(),
    tenantId: payload.tid,
    userId: payload.sub,
    membershipId: payload.mid,
    role: payload.role,
    permissions,
    ip: req.ip,
    userAgent: req.get("user-agent"),
  };

  runWithContext(ctx, () => next());
};

/** Same as authenticate, but tolerates anonymous callers (public catalogue). */
export const optionalAuthenticate: RequestHandler = (req, res, next) => {
  if (!extractBearer(req)) return next();
  return authenticate(req, res, next);
};

/* ── Authorisation ──────────────────────────────────────────────────────── */

/** Requires ALL listed permissions. */
export function authorize(...required: Permission[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) throw new UnauthorizedError();
    const missing = required.filter((p) => !req.auth!.permissions.has(p));
    if (missing.length > 0) {
      throw new ForbiddenError("Missing required permission", { required: missing });
    }
    next();
  };
}

/** Requires ANY of the listed permissions. */
export function authorizeAny(...accepted: Permission[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) throw new UnauthorizedError();
    if (!accepted.some((p) => req.auth!.permissions.has(p))) {
      throw new ForbiddenError("Missing required permission", { oneOf: accepted });
    }
    next();
  };
}

/* ── Validation ─────────────────────────────────────────────────────────────
   Every input is validated — body, query AND params. Route params are the most
   commonly forgotten, and are just as attacker-controlled as the body. */

export interface ValidationSchemas {
  body?: ZodTypeAny;
  query?: ZodTypeAny;
  params?: ZodTypeAny;
}

export function validate(schemas: ValidationSchemas): RequestHandler {
  return (req, _res, next) => {
    try {
      // Reassign the parsed result so downstream handlers get the coerced,
      // stripped object — not the raw input with extra keys still attached.
      if (schemas.params) req.params = schemas.params.parse(req.params);
      if (schemas.query) Object.defineProperty(req, "query", { value: schemas.query.parse(req.query), writable: true });
      if (schemas.body) req.body = schemas.body.parse(req.body);
      next();
    } catch (err) {
      if (err instanceof ZodError) {
        next(
          new ValidationError("Request validation failed", {
            issues: err.issues.map((i) => ({
              field: i.path.join(".") || "(root)",
              message: i.message,
              code: i.code,
            })),
          }),
        );
        return;
      }
      next(err);
    }
  };
}

/* ── Rate limiting ──────────────────────────────────────────────────────────
   Redis-backed when configured, so limits are shared across API instances. The
   in-memory fallback is per-process and therefore N× looser behind a load
   balancer — fine for local dev, flagged loudly for production. */

function makeStore(prefix: string): Store | undefined {
  const redis = getRedis();
  if (!redis) return undefined;
  return new RedisStore({
    prefix: `rl:${prefix}:`,
    sendCommand: (...args: string[]) => redis.call(...(args as [string, ...string[]])) as Promise<never>,
  });
}

interface LimiterOptions {
  windowMs: number;
  max: number;
  prefix: string;
  byUser?: boolean;
}

function makeLimiter({ windowMs, max, prefix, byUser = false }: LimiterOptions) {
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    store: makeStore(prefix),
    // Per-tenant + per-user where authenticated, so one noisy tenant cannot
    // exhaust another tenant's budget from a shared NAT address.
    keyGenerator: (req) =>
      byUser && req.auth
        ? `${req.auth.tenantId}:${req.auth.userId}`
        : (req.ip ?? "unknown"),
    handler: () => {
      throw new TooManyRequestsError();
    },
    // Skipped in tests (they would trip the limiter within one suite) and
    // behind an explicit env flag for load runs.
    skip: () => env.NODE_ENV === "test" || env.DISABLE_RATE_LIMIT,
  });
}

export const globalRateLimit = makeLimiter({ windowMs: 60_000, max: 300, prefix: "global" });

/** Auth endpoints get a much tighter bucket — this is the credential-stuffing surface. */
export const authRateLimit = makeLimiter({ windowMs: 15 * 60_000, max: 10, prefix: "auth" });

/** AI endpoints are metered because each call costs real money. */
export const aiRateLimit = makeLimiter({ windowMs: 60_000, max: 20, prefix: "ai", byUser: true });

export const writeRateLimit = makeLimiter({ windowMs: 60_000, max: 120, prefix: "write", byUser: true });

/* ── Not found ──────────────────────────────────────────────────────────── */

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({
    error: { code: "ROUTE_NOT_FOUND", message: `Cannot ${req.method} ${req.path}` },
  });
};

/* ── Error handler ──────────────────────────────────────────────────────────
   The single place errors become HTTP responses. Everything above this throws. */

function mapPrismaError(err: Prisma.PrismaClientKnownRequestError): {
  status: number;
  code: string;
  message: string;
  details?: unknown;
} {
  switch (err.code) {
    case "P2002":
      return {
        status: 409,
        code: "DUPLICATE_VALUE",
        message: "A record with this value already exists",
        details: { fields: (err.meta?.["target"] as string[]) ?? [] },
      };
    case "P2025":
      return { status: 404, code: "NOT_FOUND", message: "Record not found" };
    case "P2003":
      return {
        status: 409,
        code: "FOREIGN_KEY_VIOLATION",
        message: "Referenced record does not exist",
        details: { field: err.meta?.["field_name"] },
      };
    case "P2034":
      return {
        status: 409,
        code: "TRANSACTION_CONFLICT",
        message: "Write conflict, please retry",
      };
    default:
      return { status: 500, code: "DATABASE_ERROR", message: "A database error occurred" };
  }
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const requestId = res.getHeader("x-request-id");

  if (err instanceof AppError) {
    // Expected outcomes (validation, 404, insufficient stock) are info-level.
    // Logging them as errors trains everyone to ignore the error channel.
    logger.info(
      { requestId, code: err.code, path: req.path, details: err.details },
      err.message,
    );
    res.status(err.statusCode).json({
      error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) },
      requestId,
    });
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    const mapped = mapPrismaError(err);
    logger.warn({ requestId, prismaCode: err.code, path: req.path }, mapped.message);
    res.status(mapped.status).json({
      error: { code: mapped.code, message: mapped.message, ...(mapped.details ? { details: mapped.details } : {}) },
      requestId,
    });
    return;
  }

  if (err instanceof Prisma.PrismaClientValidationError) {
    logger.error({ requestId, path: req.path, err }, "prisma validation error");
    res.status(400).json({
      error: { code: "INVALID_QUERY", message: "The request could not be processed" },
      requestId,
    });
    return;
  }

  // Anything reaching here is a genuine bug. Log it fully, tell the client
  // nothing — stack traces and internal messages are an information leak.
  logger.error({ requestId, path: req.path, err }, "unhandled error");
  res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: isProduction
        ? "An unexpected error occurred"
        : err instanceof Error
          ? err.message
          : String(err),
    },
    requestId,
  });
}
