import { createHash, randomBytes, randomUUID } from "node:crypto";
import jwt, { type SignOptions } from "jsonwebtoken";
import { env } from "@/config/env";
import type { UserRole } from "@prisma/client";
import { UnauthorizedError } from "@/lib/errors";

export interface AccessTokenPayload {
  sub: string;            // userId
  tid: string;            // tenantId
  mid: string;            // membershipId
  role: UserRole;
  perms: string[];
}

export function signAccessToken(payload: AccessTokenPayload): string {
  const options: SignOptions = {
    expiresIn: env.JWT_ACCESS_TTL as SignOptions["expiresIn"],
    algorithm: "HS256",
    issuer: "hardware-erp",
    jwtid: randomUUID(),
  };
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, options);
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  try {
    // Pinning `algorithms` is not optional: without it a forged token with
    // alg:"none" (or a downgrade to a weaker algorithm) is accepted.
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      algorithms: ["HS256"],
      issuer: "hardware-erp",
    });
    return decoded as AccessTokenPayload;
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) {
      throw new UnauthorizedError("Access token expired", { reason: "TOKEN_EXPIRED" });
    }
    throw new UnauthorizedError("Invalid access token", { reason: "TOKEN_INVALID" });
  }
}

/**
 * Refresh tokens are opaque random bytes, not JWTs — they must be revocable,
 * and a self-contained token cannot be revoked without a denylist anyway.
 *
 * Only the SHA-256 hash is stored. A database dump therefore does not yield
 * usable sessions. (SHA-256 rather than argon2 here is deliberate: the input is
 * 256 bits of entropy, so there is nothing to brute-force, and refresh runs on
 * every token rotation where a 100ms KDF would be a real cost.)
 */
export function generateRefreshToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function refreshTokenExpiry(): Date {
  return new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
}

/** Six-digit numeric OTP for phone verification and delivery confirmation. */
export function generateOtp(): { otp: string; otpHash: string } {
  // randomInt-free but unbiased: rejection sampling on a 32-bit draw.
  let value: number;
  do {
    value = randomBytes(4).readUInt32BE(0);
  } while (value >= 4294000000);
  const otp = String(value % 1000000).padStart(6, "0");
  return { otp, otpHash: hashToken(otp) };
}
