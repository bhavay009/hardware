/**
 * Permission strings, mirroring `apps/api/src/shared/permissions.ts`.
 *
 * Duplicated for now; the shared `packages/contracts` refactor folds this and
 * `lib/types.ts` into one source both sides import.
 *
 * These gate *affordance* only — showing a user the buttons they can actually
 * use. Every route is re-checked server-side; nothing here is security.
 */
export const PERMISSIONS = {
  PRODUCT_READ: "product:read",
  PRODUCT_WRITE: "product:write",
  STOCK_READ: "stock:read",
  STOCK_ADJUST: "stock:adjust",
  ORDER_READ: "order:read",
  ORDER_UPDATE: "order:update",
  ORDER_CANCEL: "order:cancel",
  ORDER_FULFIL: "order:fulfil",
  PAYMENT_RECORD: "payment:record",
  CREDIT_MANAGE: "credit:manage",
  SUPPLIER_READ: "supplier:read",
  SUPPLIER_WRITE: "supplier:write",
  PURCHASE_ORDER_WRITE: "purchase_order:write",
  PURCHASE_ORDER_APPROVE: "purchase_order:approve",
  GOODS_RECEIPT_WRITE: "goods_receipt:write",
  CUSTOMER_READ: "customer:read",
  QUOTATION_READ: "quotation:read",
  QUOTATION_WRITE: "quotation:write",
  REPORT_SALES: "report:sales",
  REPORT_GST: "report:gst",
  REPORT_INVENTORY: "report:inventory",
  REPORT_PROFIT: "report:profit",
  TESTIMONIAL_WRITE: "testimonial:write",
  BRAND_WRITE: "brand:write",
  DELIVERY_AREA_WRITE: "delivery_area:write",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];
