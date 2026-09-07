import type { Request, Response } from "express";
import { z } from "zod";
import { env, isProduction } from "@/config/env";
import { UnauthorizedError } from "@/lib/errors";
import * as authService from "./auth.service";

/**
 * Controllers parse, delegate, and serialise. No business rules live here — if
 * an `if` about money or stock appears in this file, it is in the wrong layer.
 */

const REFRESH_COOKIE = "hw_rt";

/* ── Schemas ────────────────────────────────────────────────────────────── */

// Deliberately not a maximum-complexity regex. Length is the property that
// actually resists offline cracking; composition rules mostly push users toward
// "Password1!" and a sticky note.
const passwordSchema = z
  .string()
  .min(10, "Password must be at least 10 characters")
  .max(128, "Password must be at most 128 characters");

const phoneSchema = z
  .string()
  .regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number");

export const registerSchema = z
  .object({
    tenantId: z.string().uuid(),
    email: z.string().email().toLowerCase().optional(),
    phone: phoneSchema.optional(),
    password: passwordSchema,
    firstName: z.string().min(1).max(80).trim(),
    lastName: z.string().max(80).trim().optional(),
  })
  .refine((d) => d.email ?? d.phone, {
    message: "Provide either an email address or a phone number",
    path: ["email"],
  });

export const loginSchema = z.object({
  tenantId: z.string().uuid(),
  identifier: z.string().min(3).max(120).trim(),
  password: z.string().min(1).max(128),
});

/* ── Cookie handling ────────────────────────────────────────────────────────
   The refresh token lives in an httpOnly cookie so XSS cannot read it. The
   access token is returned in the body and held in memory by the client —
   putting it in localStorage would hand it to any injected script. */

function setRefreshCookie(res: Response, token: string, expiresAt: Date): void {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: isProduction,
    // Lax rather than Strict: Strict drops the cookie on top-level navigation
    // back from the payment gateway, silently logging the user out mid-checkout.
    sameSite: "lax",
    expires: expiresAt,
    path: "/api/v1/auth",
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  });
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE, {
    path: "/api/v1/auth",
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  });
}

function readRefreshToken(req: Request): string {
  const fromCookie = (req.cookies as Record<string, string> | undefined)?.[REFRESH_COOKIE];
  // Body fallback exists for the mobile PWAs, which have no cookie jar.
  const fromBody = (req.body as { refreshToken?: string } | undefined)?.refreshToken;
  const token = fromCookie ?? fromBody;
  if (!token) throw new UnauthorizedError("Refresh token missing");
  return token;
}

/* ── Handlers ───────────────────────────────────────────────────────────── */

export async function register(req: Request, res: Response): Promise<void> {
  const input = req.body as z.infer<typeof registerSchema>;
  const result = await authService.registerCustomer({
    ...input,
    ip: req.ip,
    userAgent: req.get("user-agent"),
  });

  setRefreshCookie(res, result.refreshToken, result.expiresAt);
  res.status(201).json(serialise(result));
}

export async function login(req: Request, res: Response): Promise<void> {
  const input = req.body as z.infer<typeof loginSchema>;
  const result = await authService.login({
    ...input,
    ip: req.ip,
    userAgent: req.get("user-agent"),
  });

  setRefreshCookie(res, result.refreshToken, result.expiresAt);
  res.json(serialise(result));
}

export async function refresh(req: Request, res: Response): Promise<void> {
  const result = await authService.refreshSession({
    refreshToken: readRefreshToken(req),
    ip: req.ip,
    userAgent: req.get("user-agent"),
  });

  setRefreshCookie(res, result.refreshToken, result.expiresAt);
  res.json(serialise(result));
}

export async function logout(req: Request, res: Response): Promise<void> {
  const token = (req.cookies as Record<string, string> | undefined)?.[REFRESH_COOKIE];
  if (token) await authService.logout(token);
  clearRefreshCookie(res);
  res.status(204).send();
}

export async function logoutAll(req: Request, res: Response): Promise<void> {
  if (!req.auth) throw new UnauthorizedError();
  await authService.logoutAllSessions(req.auth.userId);
  clearRefreshCookie(res);
  res.status(204).send();
}

export function me(req: Request, res: Response): void {
  if (!req.auth) throw new UnauthorizedError();
  res.json({
    userId: req.auth.userId,
    tenantId: req.auth.tenantId,
    membershipId: req.auth.membershipId,
    role: req.auth.role,
    permissions: [...req.auth.permissions],
  });
}

/**
 * The refresh token is never echoed in the response body — it is delivered
 * exclusively via the httpOnly cookie so client code has no way to leak it.
 */
function serialise(result: authService.AuthResult) {
  return {
    accessToken: result.accessToken,
    user: result.user,
    membership: result.membership,
  };
}
