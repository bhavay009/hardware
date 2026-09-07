import type { OrderStatus } from "@/lib/types";

export interface DashboardResponse {
  days: number;
  summary: {
    today: { revenue: number; orders: number; averageOrderValue: number };
    previous: { revenue: number; orders: number };
    period: { revenue: number; orders: number; grossProfit: number; customers: number };
    counts: { products: number; lowStock: number; pendingOrders: number; outstandingCustomers: number };
    outstandingAmount: number;
  };
  revenueSeries: Array<{ date: string; revenue: number; orders: number }>;
  salesByCategory: Array<{ categoryId: string; name: string; revenue: number; quantity: string }>;
  topProducts: Array<{ variantId: string; sku: string; name: string; revenue: number; quantity: string }>;
  ordersByStatus: Array<{ status: OrderStatus; count: number; value: number }>;
  lowStock: Array<{
    variantId: string; sku: string; productName: string; variantName: string;
    unit: string; available: string; threshold: number; reorderValue: number;
  }>;
}

export interface InventoryRow {
  variantId: string;
  sku: string;
  productName: string;
  variantName: string;
  category: string;
  unit: string;
  quantity: string;
  reserved: string;
  available: string;
  lowStockThreshold: number;
  isLow: boolean;
  costPrice: number;
  sellingPrice: number;
  stockValue: number;
  warehouses: Array<{
    id: string; name: string; code: string;
    quantity: string; reserved: string; binLocation: string | null;
  }>;
}

export interface Warehouse {
  id: string; name: string; code: string; isDefault: boolean; city: string | null;
}

export interface Supplier {
  id: string; code: string; name: string; companyName: string | null; phone: string;
  gstin: string | null; city: string | null; creditDays: number; outstandingAmount: number;
  _count: { purchaseOrders: number };
}

export interface PurchaseOrderSummary {
  id: string; poNumber: string; status: string; totalAmount: number;
  expectedDeliveryAt: string | null; createdAt: string;
  supplier: { id: string; name: string; code: string };
  warehouse: { name: string };
  _count: { items: number };
}

export interface AdminCustomer {
  id: string; code: string; name: string; customerType: string;
  companyName: string | null; gstin: string | null;
  phone: string | null; email: string | null;
  creditLimit: number; outstandingAmount: number; creditDays: number;
  isCreditBlocked: boolean; totalOrders: number; lifetimeValue: number;
  lastOrderAt: string | null; creditUsedPercent: number | null;
}

export interface GstReport {
  from: string; to: string;
  rows: Array<{
    hsnCode: string | null; taxPercent: string; taxableValue: number;
    cgst: number; sgst: number; igst: number; cess: number; total: number;
  }>;
  totals: { taxableValue: number; cgst: number; sgst: number; igst: number; cess: number; total: number };
}

export interface InventoryValuationReport {
  rows: Array<{
    variantId: string; sku: string; productName: string; unit: string;
    quantity: string; reserved: string; costPrice: number; stockValue: number;
  }>;
  totals: { stockValue: number; skus: number };
}

export interface ReceivablesReport {
  rows: Array<{
    customerProfileId: string; code: string; name: string;
    outstanding: number; creditLimit: number;
    current: number; days30: number; days60: number; days90plus: number;
  }>;
  totals: { outstanding: number; current: number; days30: number; days60: number; days90plus: number };
}

export interface AdminBrand {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  description: string | null;
  website: string | null;
  isActive: boolean;
  isFeatured: boolean;
  sortOrder: number;
}
