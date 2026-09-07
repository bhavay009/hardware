import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Express } from "express";
import { createServer } from "@/server";
import { installBigIntSerializer } from "@/lib/json";
import { ensureTestDatabase, prisma, resetDatabase, seedWorld, type TestWorld } from "../helpers/db";

/**
 * HTTP-level tests.
 *
 * These exercise the real Express app through the full middleware stack —
 * authentication, authorisation, validation, error mapping — rather than
 * calling services directly. That is the only way to catch a route that ships
 * without an `authorize()`, which is exactly the bug that matters most.
 */

let app: Express;
let world: TestWorld;

beforeAll(() => {
  ensureTestDatabase();
  installBigIntSerializer();
  app = createServer();
});

afterAll(async () => {
  await prisma.$disconnect();
});

beforeEach(async () => {
  await resetDatabase();
  world = await seedWorld();
});

async function login(email: string, password: string) {
  const res = await request(app)
    .post("/api/v1/auth/login")
    .send({ tenantId: world.tenantId, identifier: email, password });
  return res;
}

async function tokenFor(user: { email: string; password: string }) {
  const res = await login(user.email, user.password);
  return res.body.accessToken as string;
}

/* ── Health ─────────────────────────────────────────────────────────────── */

describe("GET /health", () => {
  it("responds without authentication or rate limiting", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
  });
});

/* ── Authentication ─────────────────────────────────────────────────────── */

describe("authentication", () => {
  it("logs in and returns an access token", async () => {
    const res = await login(world.customerUser.email, world.customerUser.password);
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.membership.role).toBe("CUSTOMER");
  });

  it("never returns the refresh token in the body", async () => {
    const res = await login(world.customerUser.email, world.customerUser.password);
    expect(res.body).not.toHaveProperty("refreshToken");
    expect(JSON.stringify(res.body)).not.toContain("refreshToken");
  });

  it("sets the refresh token as an httpOnly cookie scoped to the auth path", async () => {
    const res = await login(world.customerUser.email, world.customerUser.password);
    const cookies = res.headers["set-cookie"] as unknown as string[];
    const refresh = cookies.find((c) => c.startsWith("hw_rt="));

    expect(refresh).toBeDefined();
    expect(refresh).toContain("HttpOnly");
    expect(refresh).toContain("Path=/api/v1/auth");
  });

  it("gives the same error for a wrong password and an unknown user", async () => {
    const wrongPassword = await login(world.customerUser.email, "not-the-password");
    const unknownUser = await login("nobody@nowhere.in", "not-the-password");

    // Distinguishing these turns login into a user-enumeration oracle.
    expect(wrongPassword.status).toBe(401);
    expect(unknownUser.status).toBe(401);
    expect(wrongPassword.body.error.message).toBe(unknownUser.body.error.message);
  });

  it("rotates the refresh token and detects replay of a spent one", async () => {
    const first = await login(world.customerUser.email, world.customerUser.password);
    const originalCookie = (first.headers["set-cookie"] as unknown as string[])[0]!;

    // First refresh succeeds and issues a new cookie.
    const refreshed = await request(app).post("/api/v1/auth/refresh").set("Cookie", originalCookie);
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.accessToken).toBeTruthy();

    // Replaying the now-spent cookie is treated as theft.
    const replay = await request(app).post("/api/v1/auth/refresh").set("Cookie", originalCookie);
    expect(replay.status).toBe(401);
    expect(replay.body.error.details.reason).toBe("TOKEN_REUSE_DETECTED");

    // …and the whole family is revoked, so the *valid* cookie dies too.
    const newCookie = (refreshed.headers["set-cookie"] as unknown as string[])[0]!;
    const afterRevocation = await request(app).post("/api/v1/auth/refresh").set("Cookie", newCookie);
    expect(afterRevocation.status).toBe(401);
  });

  it("rejects a request with no token", async () => {
    const res = await request(app).get("/api/v1/cart");
    expect(res.status).toBe(401);
  });

  it("rejects a forged token", async () => {
    const res = await request(app)
      .get("/api/v1/auth/me")
      .set("authorization", "Bearer not.a.real.token");
    expect(res.status).toBe(401);
  });

  it("returns the resolved permission set from /me", async () => {
    const token = await tokenFor(world.customerUser);
    const res = await request(app).get("/api/v1/auth/me").set("authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.permissions).toContain("order:read:own");
    expect(res.body.permissions).not.toContain("product:write");
  });
});

/* ── Authorisation ──────────────────────────────────────────────────────── */

describe("authorisation", () => {
  it("blocks a customer from creating a product", async () => {
    const token = await tokenFor(world.customerUser);
    const res = await request(app)
      .post("/api/v1/catalog/products")
      .set("authorization", `Bearer ${token}`)
      .send({
        name: "Sneaky", slug: "sneaky", categoryId: world.categoryId,
        variants: [{ sku: "X", name: "X", costPrice: 1, mrp: 2, sellingPrice: 2, unit: "PIECE" }],
      });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
    expect(res.body.error.details.required).toContain("product:write");
  });

  it("blocks a customer from the admin dashboard", async () => {
    const token = await tokenFor(world.customerUser);
    const res = await request(app).get("/api/v1/admin/dashboard").set("authorization", `Bearer ${token}`);
    expect(res.status).toBe(403);
  });

  it("allows an admin through", async () => {
    const token = await tokenFor(world.adminUser);
    const res = await request(app).get("/api/v1/admin/dashboard").set("authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.summary).toBeDefined();
  });

  it("lets a customer read their own orders but not everyone's", async () => {
    const customerToken = await tokenFor(world.customerUser);

    // An order belonging to a *different* customer in the same tenant.
    const other = await prisma.user.create({
      data: { email: "other@test.in", firstName: "Other", passwordHash: "x" },
    });
    const otherMembership = await prisma.membership.create({
      data: { userId: other.id, tenantId: world.tenantId, role: "CUSTOMER", status: "ACTIVE" },
    });
    const otherOrder = await prisma.order.create({
      data: {
        tenantId: world.tenantId,
        orderNumber: "ORD/TEST/09999",
        membershipId: otherMembership.id,
        paymentMethod: "CASH_ON_DELIVERY",
        subtotal: 1000, taxableAmount: 1000, totalAmount: 1180,
      },
    });

    const list = await request(app).get("/api/v1/orders").set("authorization", `Bearer ${customerToken}`);
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(0); // scoped to their own

    const direct = await request(app)
      .get(`/api/v1/orders/${otherOrder.id}`)
      .set("authorization", `Bearer ${customerToken}`);
    // 403, not 404 — the order exists, they just may not see it.
    expect(direct.status).toBe(403);
  });
});

/* ── Validation ─────────────────────────────────────────────────────────── */

describe("validation", () => {
  it("returns field-level issues for a bad body", async () => {
    const res = await request(app)
      .post("/api/v1/auth/login")
      .send({ tenantId: "not-a-uuid", identifier: "", password: "" });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("VALIDATION_FAILED");
    const fields = res.body.error.details.issues.map((i: { field: string }) => i.field);
    expect(fields).toContain("tenantId");
  });

  it("validates query parameters, not just bodies", async () => {
    const token = await tokenFor(world.adminUser);
    const res = await request(app)
      .get("/api/v1/admin/dashboard?days=9999")
      .set("authorization", `Bearer ${token}`);
    expect(res.status).toBe(422);
  });

  it("validates route params", async () => {
    const token = await tokenFor(world.customerUser);
    const res = await request(app)
      .get("/api/v1/orders/not-a-uuid")
      .set("authorization", `Bearer ${token}`);
    expect(res.status).toBe(422);
  });

  it("rejects an unknown route with a stable code", async () => {
    const res = await request(app).get("/api/v1/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("ROUTE_NOT_FOUND");
  });

  it("attaches a request id to every error for tracing", async () => {
    const res = await request(app).get("/api/v1/cart");
    expect(res.body.requestId).toBeTruthy();
    expect(res.headers["x-request-id"]).toBe(res.body.requestId);
  });
});

/* ── Tenant isolation ───────────────────────────────────────────────────── */

describe("tenant isolation", () => {
  it("does not leak another tenant's products through the catalogue", async () => {
    const otherWorld = await seedWorld();

    const res = await request(app)
      .get("/api/v1/catalog/products")
      .set("x-tenant-id", world.tenantId);

    expect(res.status).toBe(200);
    const ids = res.body.data.map((p: { id: string }) => p.id);
    expect(ids).toContain(world.productId);
    expect(ids).not.toContain(otherWorld.productId);
  });

  it("does not let a token from one tenant read another tenant's orders", async () => {
    const otherWorld = await seedWorld();

    const otherOrder = await prisma.order.create({
      data: {
        tenantId: otherWorld.tenantId,
        orderNumber: "ORD/OTHER/00001",
        membershipId: otherWorld.customerUser.membershipId,
        paymentMethod: "CASH_ON_DELIVERY",
        subtotal: 1000, taxableAmount: 1000, totalAmount: 1180,
      },
    });

    const token = await tokenFor(world.adminUser);
    const res = await request(app)
      .get(`/api/v1/orders/${otherOrder.id}`)
      .set("authorization", `Bearer ${token}`);

    // The tenant scope makes it invisible, so 404 is correct here — an admin of
    // shop A should not learn that an order id exists in shop B.
    expect(res.status).toBe(404);
  });

  it("scopes the admin dashboard to the caller's tenant", async () => {
    const otherWorld = await seedWorld();
    await prisma.product.create({
      data: {
        tenantId: otherWorld.tenantId,
        name: "Other shop extra", slug: "other-extra",
        categoryId: otherWorld.categoryId, status: "ACTIVE",
      },
    });

    const token = await tokenFor(world.adminUser);
    const res = await request(app).get("/api/v1/admin/dashboard").set("authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.summary.counts.products).toBe(1); // only this tenant's
  });
});

/* ── Security headers & CORS ────────────────────────────────────────────── */

describe("security", () => {
  it("does not advertise the framework", async () => {
    const res = await request(app).get("/health");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("sets the standard hardening headers", async () => {
    const res = await request(app).get("/health");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBeDefined();
  });

  it("rejects a disallowed CORS origin with a clean 403, not a 500", async () => {
    const res = await request(app)
      .get("/api/v1/catalog/categories")
      .set("Origin", "http://evil.example");

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
  });

  it("allows a configured origin", async () => {
    const res = await request(app)
      .get("/api/v1/catalog/categories")
      .set("Origin", "http://localhost:3000")
      .set("x-tenant-id", world.tenantId);

    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBe("http://localhost:3000");
  });
});

/* ── Cart ───────────────────────────────────────────────────────────────── */

describe("cart", () => {
  it("adds an item and reports live availability", async () => {
    const token = await tokenFor(world.customerUser);
    const res = await request(app)
      .post("/api/v1/cart/items")
      .set("authorization", `Bearer ${token}`)
      .send({ variantId: world.variantId, quantity: 10 });

    expect(res.status).toBe(201);
    expect(res.body.lines).toHaveLength(1);
    expect(res.body.lines[0].lineTotal).toBe(395000);
    expect(res.body.lines[0].isOutOfStock).toBe(false);
    expect(res.body.summary.subtotal).toBe(395000);
  });

  it("flags a line that exceeds available stock rather than rejecting the cart", async () => {
    const token = await tokenFor(world.customerUser);
    await request(app)
      .post("/api/v1/cart/items")
      .set("authorization", `Bearer ${token}`)
      .send({ variantId: world.variantId, quantity: 5000 });

    const res = await request(app).get("/api/v1/cart").set("authorization", `Bearer ${token}`);
    expect(res.body.lines[0].exceedsAvailable).toBe(true);
    expect(res.body.hasBlockingIssues).toBe(true);
  });

  it("treats setting quantity to zero as removal", async () => {
    const token = await tokenFor(world.customerUser);
    await request(app)
      .post("/api/v1/cart/items")
      .set("authorization", `Bearer ${token}`)
      .send({ variantId: world.variantId, quantity: 5 });

    const res = await request(app)
      .patch(`/api/v1/cart/items/${world.variantId}`)
      .set("authorization", `Bearer ${token}`)
      .send({ quantity: 0 });

    expect(res.status).toBe(200);
    expect(res.body.lines).toHaveLength(0);
  });
});
