import { describe, expect, it } from "vitest";
import { UserRole } from "@prisma/client";
import { PERMISSIONS, permissionsForRole, resolvePermissions } from "@/shared/permissions";

/**
 * Authorisation.
 *
 * Middleware asserts permissions, never roles, so these tests are the contract
 * that keeps a role from silently gaining or losing capability in a refactor.
 */

describe("role defaults", () => {
  it("gives a customer only their own orders, never everyone's", () => {
    const p = resolvePermissions(UserRole.CUSTOMER);
    expect(p.has(PERMISSIONS.ORDER_READ_OWN)).toBe(true);
    expect(p.has(PERMISSIONS.ORDER_READ)).toBe(false);
  });

  it("does not let a customer write products or see reports", () => {
    const p = resolvePermissions(UserRole.CUSTOMER);
    expect(p.has(PERMISSIONS.PRODUCT_WRITE)).toBe(false);
    expect(p.has(PERMISSIONS.REPORT_PROFIT)).toBe(false);
    expect(p.has(PERMISSIONS.CREDIT_MANAGE)).toBe(false);
  });

  it("lets warehouse staff move stock but not see profit", () => {
    const p = resolvePermissions(UserRole.WAREHOUSE_STAFF);
    expect(p.has(PERMISSIONS.STOCK_ADJUST)).toBe(true);
    expect(p.has(PERMISSIONS.ORDER_FULFIL)).toBe(true);
    expect(p.has(PERMISSIONS.REPORT_PROFIT)).toBe(false);
    expect(p.has(PERMISSIONS.REPORT_GST)).toBe(false);
  });

  it("lets a delivery partner complete deliveries and collect cash, nothing else", () => {
    const p = resolvePermissions(UserRole.DELIVERY_PARTNER);
    expect(p.has(PERMISSIONS.DELIVERY_COMPLETE)).toBe(true);
    expect(p.has(PERMISSIONS.PAYMENT_RECORD)).toBe(true);
    expect(p.has(PERMISSIONS.PRODUCT_WRITE)).toBe(false);
    expect(p.has(PERMISSIONS.STOCK_ADJUST)).toBe(false);
  });

  it("gives an admin everything except the platform surface", () => {
    const p = resolvePermissions(UserRole.ADMIN);
    expect(p.has(PERMISSIONS.REPORT_PROFIT)).toBe(true);
    expect(p.has(PERMISSIONS.USER_MANAGE)).toBe(true);
    // Tenant provisioning belongs to the platform operator, not a shop owner.
    expect(p.has(PERMISSIONS.TENANT_MANAGE)).toBe(false);
  });

  it("gives a super admin the platform surface", () => {
    const p = resolvePermissions(UserRole.SUPER_ADMIN);
    expect(p.has(PERMISSIONS.TENANT_MANAGE)).toBe(true);
    expect(p.has(PERMISSIONS.PLAN_MANAGE)).toBe(true);
  });
});

describe("grants and denials", () => {
  it("adds an explicit grant on top of the role — the 'senior cashier' case", () => {
    const p = resolvePermissions(UserRole.WAREHOUSE_STAFF, [PERMISSIONS.REPORT_PROFIT]);
    expect(p.has(PERMISSIONS.REPORT_PROFIT)).toBe(true);
  });

  it("removes an explicit denial from the role default", () => {
    const p = resolvePermissions(UserRole.ADMIN, [], [PERMISSIONS.REPORT_PROFIT]);
    expect(p.has(PERMISSIONS.REPORT_PROFIT)).toBe(false);
  });

  it("applies denial last so revoking never depends on also removing a grant", () => {
    const p = resolvePermissions(
      UserRole.WAREHOUSE_STAFF,
      [PERMISSIONS.REPORT_PROFIT],
      [PERMISSIONS.REPORT_PROFIT],
    );
    expect(p.has(PERMISSIONS.REPORT_PROFIT)).toBe(false);
  });

  it("ignores an unknown permission string rather than throwing", () => {
    const p = resolvePermissions(UserRole.CUSTOMER, ["not:a:real:permission"]);
    expect(p.has("not:a:real:permission")).toBe(true);
    expect(p.has(PERMISSIONS.PRODUCT_WRITE)).toBe(false);
  });
});

describe("permissionsForRole", () => {
  it("returns a non-empty set for every role", () => {
    for (const role of Object.values(UserRole)) {
      expect(permissionsForRole(role).length).toBeGreaterThan(0);
    }
  });
});
