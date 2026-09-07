import { randomUUID } from "node:crypto";
import { MembershipStatus, TenantStatus, UserRole, type Membership, type User } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError } from "@/lib/errors";
import { hashPassword, verifyPassword } from "@/lib/password";
import {
  generateRefreshToken,
  hashToken,
  refreshTokenExpiry,
  signAccessToken,
} from "@/lib/tokens";
import { logger } from "@/lib/logger";
import { resolvePermissions } from "@/shared/permissions";

/**
 * Authentication.
 *
 * Access tokens are short-lived JWTs (15 min). Refresh tokens are opaque,
 * stored hashed, rotated on every use, and grouped into a *family* so that
 * replay of a spent token can be detected and the whole family killed.
 */

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

export interface AuthResult {
  accessToken: string;
  refreshToken: string;
  expiresAt: Date;
  user: { id: string; firstName: string; lastName: string | null; email: string | null; phone: string | null };
  membership: { id: string; tenantId: string; role: UserRole; permissions: string[] };
}

/* ── Registration ───────────────────────────────────────────────────────── */

export async function registerCustomer(input: {
  tenantId: string;
  email?: string;
  phone?: string;
  password: string;
  firstName: string;
  lastName?: string;
  ip?: string;
  userAgent?: string;
}): Promise<AuthResult> {
  if (!input.email && !input.phone) {
    throw new ConflictError("An email address or phone number is required");
  }

  await assertTenantActive(input.tenantId);

  // A User is a global identity: the same person can already exist because they
  // buy from a different shop on the platform. In that case we attach a new
  // membership rather than refusing the registration.
  const existing = await prisma.user.findFirst({
    where: {
      OR: [
        ...(input.email ? [{ email: input.email }] : []),
        ...(input.phone ? [{ phone: input.phone }] : []),
      ],
    },
    include: { memberships: { where: { tenantId: input.tenantId } } },
  });

  if (existing && existing.memberships.length > 0) {
    throw new ConflictError("An account with these details already exists for this store");
  }

  const passwordHash = await hashPassword(input.password);

  const { user, membership } = await prisma.$transaction(async (tx) => {
    const user =
      existing ??
      (await tx.user.create({
        data: {
          email: input.email ?? null,
          phone: input.phone ?? null,
          passwordHash,
          firstName: input.firstName,
          lastName: input.lastName ?? null,
        },
      }));

    const membership = await tx.membership.create({
      data: {
        userId: user.id,
        tenantId: input.tenantId,
        role: UserRole.CUSTOMER,
        status: MembershipStatus.ACTIVE,
        joinedAt: new Date(),
      },
    });

    // Sequential per-tenant customer code, generated from the current count.
    // Adequate here because a duplicate is caught by the unique constraint and
    // customer creation is not a high-concurrency path (unlike invoices, which
    // use the locked NumberSequence).
    const count = await tx.customerProfile.count({ where: { tenantId: input.tenantId } });
    await tx.customerProfile.create({
      data: {
        tenantId: input.tenantId,
        membershipId: membership.id,
        code: `CUST-${String(count + 1).padStart(5, "0")}`,
      },
    });

    return { user, membership };
  });

  logger.info({ userId: user.id, tenantId: input.tenantId }, "customer registered");
  return issueSession(user, membership, input.ip, input.userAgent);
}

/* ── Login ──────────────────────────────────────────────────────────────── */

export async function login(input: {
  tenantId: string;
  identifier: string; // email or phone
  password: string;
  ip?: string;
  userAgent?: string;
}): Promise<AuthResult> {
  await assertTenantActive(input.tenantId);

  const user = await prisma.user.findFirst({
    where: {
      OR: [{ email: input.identifier }, { phone: input.identifier }],
      deletedAt: null,
    },
    include: {
      memberships: {
        where: { tenantId: input.tenantId, deletedAt: null },
        take: 1,
      },
    },
  });

  // Uniform failure message and shape for "no such user", "wrong password" and
  // "no membership". Distinguishing them turns login into a user-enumeration
  // oracle.
  const invalid = () => new UnauthorizedError("Invalid credentials");

  if (!user || !user.passwordHash) throw invalid();

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    throw new UnauthorizedError("Account temporarily locked. Try again later.", {
      lockedUntil: user.lockedUntil,
    });
  }

  const ok = await verifyPassword(input.password, user.passwordHash);
  if (!ok) {
    await recordFailedAttempt(user);
    throw invalid();
  }

  const membership = user.memberships[0];
  if (!membership) throw invalid();
  if (membership.status !== MembershipStatus.ACTIVE) {
    throw new ForbiddenError("This account has been suspended");
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
  });

  return issueSession(user, membership, input.ip, input.userAgent);
}

async function recordFailedAttempt(user: User): Promise<void> {
  const attempts = user.failedLoginAttempts + 1;
  await prisma.user.update({
    where: { id: user.id },
    data: {
      failedLoginAttempts: attempts,
      // Lockout complements rate limiting: the limiter caps requests per IP,
      // this caps attempts per *account* across a distributed attack.
      lockedUntil:
        attempts >= MAX_FAILED_ATTEMPTS
          ? new Date(Date.now() + LOCKOUT_MINUTES * 60_000)
          : null,
    },
  });
}

/* ── Refresh with rotation + reuse detection ────────────────────────────── */

/**
 * Rotating refresh tokens with theft detection.
 *
 * Each refresh issues a new token and marks the presented one used, both
 * tagged with the same `familyId`. If an already-used token is presented again,
 * the only explanations are a stolen token being replayed or a client bug — and
 * we cannot tell which. So we revoke the entire family, forcing re-login.
 *
 * The attacker gets at most one refresh cycle before the legitimate client's
 * next refresh trips the detector (or vice versa).
 */
export async function refreshSession(input: {
  refreshToken: string;
  ip?: string;
  userAgent?: string;
}): Promise<AuthResult> {
  const tokenHash = hashToken(input.refreshToken);

  const stored = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    include: {
      user: {
        include: { memberships: { where: { deletedAt: null } } },
      },
    },
  });

  if (!stored) throw new UnauthorizedError("Invalid refresh token");

  if (stored.usedAt || stored.revokedAt) {
    await prisma.refreshToken.updateMany({
      where: { familyId: stored.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    logger.warn(
      { userId: stored.userId, familyId: stored.familyId },
      "refresh token reuse detected — family revoked",
    );
    throw new UnauthorizedError("Session revoked. Please sign in again.", {
      reason: "TOKEN_REUSE_DETECTED",
    });
  }

  if (stored.expiresAt < new Date()) {
    throw new UnauthorizedError("Refresh token expired");
  }

  const membership = stored.user.memberships[0];
  if (!membership || membership.status !== MembershipStatus.ACTIVE) {
    throw new UnauthorizedError("Session is no longer valid");
  }

  const { token, tokenHash: newHash } = generateRefreshToken();
  const expiresAt = refreshTokenExpiry();

  await prisma.$transaction([
    prisma.refreshToken.update({
      where: { id: stored.id },
      data: { usedAt: new Date() },
    }),
    prisma.refreshToken.create({
      data: {
        userId: stored.userId,
        tokenHash: newHash,
        familyId: stored.familyId, // same family — rotation, not a new session
        expiresAt,
        ipAddress: input.ip ?? null,
        userAgent: input.userAgent ?? null,
      },
    }),
  ]);

  return buildResult(stored.user, membership, token, expiresAt);
}

/* ── Logout ─────────────────────────────────────────────────────────────── */

/** Revokes the whole family, so logging out on one device ends that session chain. */
export async function logout(refreshToken: string): Promise<void> {
  const tokenHash = hashToken(refreshToken);
  const stored = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    select: { familyId: true },
  });
  if (!stored) return; // idempotent: logging out twice is not an error

  await prisma.refreshToken.updateMany({
    where: { familyId: stored.familyId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function logoutAllSessions(userId: string): Promise<void> {
  await prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/* ── Session issuance ───────────────────────────────────────────────────── */

async function issueSession(
  user: User,
  membership: Membership,
  ip?: string,
  userAgent?: string,
): Promise<AuthResult> {
  const { token, tokenHash } = generateRefreshToken();
  const expiresAt = refreshTokenExpiry();

  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash,
      familyId: randomUUID(), // a fresh login starts a new family
      expiresAt,
      ipAddress: ip ?? null,
      userAgent: userAgent ?? null,
    },
  });

  return buildResult(user, membership, token, expiresAt);
}

function buildResult(
  user: User,
  membership: Membership,
  refreshToken: string,
  expiresAt: Date,
): AuthResult {
  const permissions = resolvePermissions(
    membership.role,
    membership.extraPermissions,
    membership.deniedPermissions,
  );

  const accessToken = signAccessToken({
    sub: user.id,
    tid: membership.tenantId,
    mid: membership.id,
    role: membership.role,
    perms: membership.extraPermissions,
  });

  return {
    accessToken,
    refreshToken,
    expiresAt,
    user: {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      phone: user.phone,
    },
    membership: {
      id: membership.id,
      tenantId: membership.tenantId,
      role: membership.role,
      permissions: [...permissions],
    },
  };
}

async function assertTenantActive(tenantId: string): Promise<void> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { status: true, deletedAt: true },
  });
  if (!tenant || tenant.deletedAt) throw new NotFoundError("Store");
  if (tenant.status === TenantStatus.SUSPENDED || tenant.status === TenantStatus.CANCELLED) {
    throw new ForbiddenError("This store is not currently accepting sign-ins");
  }
}

/** Housekeeping: drop tokens that expired or were revoked long ago. */
export async function pruneExpiredTokens(olderThanDays = 7): Promise<number> {
  const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000);
  const { count } = await prisma.refreshToken.deleteMany({
    where: { OR: [{ expiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }] },
  });
  return count;
}
