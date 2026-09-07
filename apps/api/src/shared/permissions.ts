import { UserRole } from "@prisma/client";

/**
 * Permission-based authorisation.
 *
 * Middleware asserts *permissions*, never roles. Roles are just named bundles of
 * permissions, plus per-membership grants and denials on top.
 *
 * This matters the first time a shop says "my senior cashier should be able to
 * approve returns but not see profit reports". With role checks that is a code
 * change and a deploy; with permissions it is two rows in `extraPermissions`.
 */

export const PERMISSIONS = {
  // Catalogue
  PRODUCT_READ: "product:read",
  PRODUCT_WRITE: "product:write",
  PRODUCT_DELETE: "product:delete",
  CATEGORY_WRITE: "category:write",
  PRICE_WRITE: "price:write",

  // Inventory
  STOCK_READ: "stock:read",
  STOCK_ADJUST: "stock:adjust",
  STOCK_TRANSFER: "stock:transfer",
  WAREHOUSE_WRITE: "warehouse:write",

  // Orders
  ORDER_READ: "order:read",
  ORDER_READ_OWN: "order:read:own",
  ORDER_CREATE: "order:create",
  ORDER_UPDATE: "order:update",
  ORDER_CANCEL: "order:cancel",
  ORDER_FULFIL: "order:fulfil",

  // Money
  INVOICE_READ: "invoice:read",
  INVOICE_WRITE: "invoice:write",
  PAYMENT_READ: "payment:read",
  PAYMENT_RECORD: "payment:record",
  REFUND_ISSUE: "refund:issue",
  CREDIT_MANAGE: "credit:manage",
  CREDIT_OVERRIDE: "credit:override",

  // Procurement
  SUPPLIER_READ: "supplier:read",
  SUPPLIER_WRITE: "supplier:write",
  PURCHASE_ORDER_WRITE: "purchase_order:write",
  PURCHASE_ORDER_APPROVE: "purchase_order:approve",
  GOODS_RECEIPT_WRITE: "goods_receipt:write",

  // Delivery
  DELIVERY_READ: "delivery:read",
  DELIVERY_ASSIGN: "delivery:assign",
  DELIVERY_COMPLETE: "delivery:complete",

  // Customers & quotations
  CUSTOMER_READ: "customer:read",
  CUSTOMER_WRITE: "customer:write",
  QUOTATION_READ: "quotation:read",
  QUOTATION_WRITE: "quotation:write",

  // Reporting
  REPORT_SALES: "report:sales",
  REPORT_PROFIT: "report:profit",
  REPORT_GST: "report:gst",
  REPORT_INVENTORY: "report:inventory",

  // Administration
  USER_MANAGE: "user:manage",
  SETTINGS_WRITE: "settings:write",
  AUDIT_READ: "audit:read",

  // Storefront / marketing
  TESTIMONIAL_WRITE: "testimonial:write",
  BRAND_WRITE: "brand:write",
  DELIVERY_AREA_WRITE: "delivery_area:write",

  // Platform (super admin only)
  TENANT_MANAGE: "platform:tenant:manage",
  PLAN_MANAGE: "platform:plan:manage",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const P = PERMISSIONS;

const CUSTOMER_PERMISSIONS: Permission[] = [
  P.PRODUCT_READ,
  P.ORDER_READ_OWN,
  P.ORDER_CREATE,
  P.QUOTATION_READ,
  P.INVOICE_READ,
];

const DELIVERY_PARTNER_PERMISSIONS: Permission[] = [
  P.DELIVERY_READ,
  P.DELIVERY_COMPLETE,
  P.ORDER_READ,
  P.PAYMENT_RECORD, // collects cash on delivery
];

const WAREHOUSE_PERMISSIONS: Permission[] = [
  P.PRODUCT_READ,
  P.STOCK_READ,
  P.STOCK_ADJUST,
  P.STOCK_TRANSFER,
  P.ORDER_READ,
  P.ORDER_FULFIL,
  P.GOODS_RECEIPT_WRITE,
  P.SUPPLIER_READ,
  P.REPORT_INVENTORY,
];

const SALES_MANAGER_PERMISSIONS: Permission[] = [
  P.PRODUCT_READ, P.PRODUCT_WRITE, P.PRICE_WRITE,
  P.STOCK_READ,
  P.ORDER_READ, P.ORDER_CREATE, P.ORDER_UPDATE, P.ORDER_CANCEL,
  P.INVOICE_READ, P.INVOICE_WRITE,
  P.PAYMENT_READ, P.PAYMENT_RECORD,
  P.CUSTOMER_READ, P.CUSTOMER_WRITE,
  P.CREDIT_MANAGE,
  P.QUOTATION_READ, P.QUOTATION_WRITE,
  P.DELIVERY_READ, P.DELIVERY_ASSIGN,
  P.SUPPLIER_READ,
  P.REPORT_SALES, P.REPORT_INVENTORY,
  // Marketing content, not delivery-service-area configuration — that stays
  // admin-only.
  P.TESTIMONIAL_WRITE, P.BRAND_WRITE,
];

// Admin gets everything except the platform surface.
const ADMIN_PERMISSIONS: Permission[] = Object.values(P).filter(
  (p) => !p.startsWith("platform:"),
) as Permission[];

const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  [UserRole.SUPER_ADMIN]: Object.values(P) as Permission[],
  [UserRole.ADMIN]: ADMIN_PERMISSIONS,
  [UserRole.SALES_MANAGER]: SALES_MANAGER_PERMISSIONS,
  [UserRole.WAREHOUSE_STAFF]: WAREHOUSE_PERMISSIONS,
  [UserRole.DELIVERY_PARTNER]: DELIVERY_PARTNER_PERMISSIONS,
  [UserRole.CUSTOMER]: CUSTOMER_PERMISSIONS,
};

/**
 * Effective permissions = role defaults + explicit grants − explicit denials.
 * Denials are applied last and always win, so revoking access never depends on
 * remembering to also remove a grant.
 */
export function resolvePermissions(
  role: UserRole,
  extra: readonly string[] = [],
  denied: readonly string[] = [],
): Set<string> {
  const set = new Set<string>(ROLE_PERMISSIONS[role]);
  for (const p of extra) set.add(p);
  for (const p of denied) set.delete(p);
  return set;
}

export function permissionsForRole(role: UserRole): readonly Permission[] {
  return ROLE_PERMISSIONS[role];
}
