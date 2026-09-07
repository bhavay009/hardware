"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import type { DeliveryArea, Page, Testimonial } from "@/lib/types";
import type {
  AdminBrand, AdminCustomer, DashboardResponse, GstReport, InventoryRow,
  InventoryValuationReport, PurchaseOrderSummary, ReceivablesReport, Supplier, Warehouse,
} from "@/lib/admin-types";

export const adminKeys = {
  dashboard: (days: number) => ["admin", "dashboard", days] as const,
  inventory: (params: Record<string, unknown>) => ["admin", "inventory", params] as const,
  suppliers: ["admin", "suppliers"] as const,
  warehouses: ["admin", "warehouses"] as const,
  purchaseOrders: (params: Record<string, unknown>) => ["admin", "purchase-orders", params] as const,
  customers: ["admin", "customers"] as const,
  gst: (from: string, to: string) => ["admin", "reports", "gst", from, to] as const,
  inventoryReport: ["admin", "reports", "inventory"] as const,
  receivables: ["admin", "reports", "receivables"] as const,
};

/** Admin data is only fetched once a session exists — avoids a 401 flash on load. */
function useAdminEnabled() {
  const isReady = useAuthStore((s) => s.isReady);
  const isAuthed = useAuthStore((s) => s.accessToken !== null);
  return isReady && isAuthed;
}

export function useDashboard(days: number) {
  return useQuery({
    queryKey: adminKeys.dashboard(days),
    queryFn: () => api.get<DashboardResponse>(`/admin/dashboard?days=${days}`),
    enabled: useAdminEnabled(),
    // The dashboard is glanced at repeatedly through the day; a short stale
    // window keeps it responsive without hammering six aggregates per focus.
    staleTime: 60_000,
  });
}

export function useInventory(params: { search?: string; lowOnly?: boolean }) {
  const qs = new URLSearchParams();
  if (params.search) qs.set("search", params.search);
  if (params.lowOnly) qs.set("lowOnly", "true");
  qs.set("limit", "50");

  return useQuery({
    queryKey: adminKeys.inventory(params),
    queryFn: () => api.get<Page<InventoryRow>>(`/admin/inventory?${qs}`),
    enabled: useAdminEnabled(),
    placeholderData: (prev) => prev,
  });
}

export function useWarehouses() {
  return useQuery({
    queryKey: adminKeys.warehouses,
    queryFn: () => api.get<{ data: Warehouse[] }>("/admin/warehouses"),
    enabled: useAdminEnabled(),
    staleTime: 10 * 60_000,
  });
}

export function useSuppliers() {
  return useQuery({
    queryKey: adminKeys.suppliers,
    queryFn: () => api.get<{ data: Supplier[] }>("/admin/suppliers"),
    enabled: useAdminEnabled(),
  });
}

export function usePurchaseOrders(status?: string) {
  return useQuery({
    queryKey: adminKeys.purchaseOrders({ status }),
    queryFn: () =>
      api.get<Page<PurchaseOrderSummary>>(
        `/admin/purchase-orders${status ? `?status=${status}` : ""}`,
      ),
    enabled: useAdminEnabled(),
  });
}

export function useAdminCustomers() {
  return useQuery({
    queryKey: adminKeys.customers,
    queryFn: () => api.get<Page<AdminCustomer>>("/admin/customers?limit=50"),
    enabled: useAdminEnabled(),
  });
}

export function useGstReport(from: string, to: string) {
  return useQuery({
    queryKey: adminKeys.gst(from, to),
    queryFn: () => api.get<GstReport>(`/admin/reports/gst?from=${from}&to=${to}`),
    enabled: useAdminEnabled() && Boolean(from && to),
  });
}

export function useInventoryReport() {
  return useQuery({
    queryKey: adminKeys.inventoryReport,
    queryFn: () => api.get<InventoryValuationReport>("/admin/reports/inventory"),
    enabled: useAdminEnabled(),
  });
}

export function useReceivablesReport() {
  return useQuery({
    queryKey: adminKeys.receivables,
    queryFn: () => api.get<ReceivablesReport>("/admin/reports/receivables"),
    enabled: useAdminEnabled(),
  });
}

/* ── Mutations ──────────────────────────────────────────────────────────── */

export function useAdjustStock() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      warehouseId: string;
      reason: string;
      notes?: string;
      lines: Array<{ variantId: string; difference: number }>;
    }) => api.post("/admin/inventory/adjust", input),
    onSuccess: () => {
      // An adjustment moves stock, which changes both the inventory list and
      // the dashboard's low-stock count.
      void qc.invalidateQueries({ queryKey: ["admin", "inventory"] });
      void qc.invalidateQueries({ queryKey: ["admin", "dashboard"] });
      void qc.invalidateQueries({ queryKey: ["admin", "reports"] });
    },
  });
}

export function useTransitionOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: "confirm" | "pack" | "dispatch" }) =>
      api.post(`/orders/${id}/${action}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["orders"] });
      void qc.invalidateQueries({ queryKey: ["admin", "dashboard"] });
      // Dispatch deducts stock, so inventory is stale too.
      void qc.invalidateQueries({ queryKey: ["admin", "inventory"] });
    },
  });
}

export function useTransitionPurchaseOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      api.post(`/admin/purchase-orders/${id}/status`, { status }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin", "purchase-orders"] }),
  });
}

/* ── Delivery areas ─────────────────────────────────────────────────────── */

export function useAdminDeliveryAreas() {
  return useQuery({
    queryKey: ["admin", "delivery-areas"],
    queryFn: () => api.get<{ data: DeliveryArea[] }>("/delivery-areas"),
    enabled: useAdminEnabled(),
  });
}

export function useCreateDeliveryArea() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { pincode: string; label?: string; isActive?: boolean; deliveryChargePaise?: number }) =>
      api.post<DeliveryArea>("/delivery-areas", input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin", "delivery-areas"] }),
  });
}

export function useUpdateDeliveryArea() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: { id: string; label?: string; isActive?: boolean; deliveryChargePaise?: number }) =>
      api.patch<DeliveryArea>(`/delivery-areas/${id}`, input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin", "delivery-areas"] }),
  });
}

export function useDeleteDeliveryArea() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/delivery-areas/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin", "delivery-areas"] }),
  });
}

/* ── Testimonials ───────────────────────────────────────────────────────── */

export function useAdminTestimonials() {
  return useQuery({
    queryKey: ["admin", "testimonials"],
    queryFn: () => api.get<{ data: Testimonial[] }>("/testimonials"),
    enabled: useAdminEnabled(),
  });
}

export function useCreateTestimonial() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      quote: string; authorName: string; authorRole?: string; authorCompany?: string;
      isFeatured?: boolean; sortOrder?: number; isActive?: boolean;
    }) => api.post<Testimonial>("/testimonials", input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin", "testimonials"] }),
  });
}

export function useUpdateTestimonial() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: {
      id: string; quote?: string; authorName?: string; authorRole?: string; authorCompany?: string;
      isFeatured?: boolean; sortOrder?: number; isActive?: boolean;
    }) => api.patch<Testimonial>(`/testimonials/${id}`, input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin", "testimonials"] }),
  });
}

export function useDeleteTestimonial() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/testimonials/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin", "testimonials"] }),
  });
}

/* ── Brands ─────────────────────────────────────────────────────────────── */

export function useAdminBrands() {
  return useQuery({
    queryKey: ["admin", "brands"],
    queryFn: () => api.get<{ data: AdminBrand[] }>("/catalog/brands"),
    enabled: useAdminEnabled(),
  });
}

export function useCreateBrand() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      name: string; slug?: string; logoUrl?: string; description?: string; website?: string;
      isActive?: boolean; isFeatured?: boolean; sortOrder?: number;
    }) => api.post<AdminBrand>("/catalog/brands", input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin", "brands"] });
      void qc.invalidateQueries({ queryKey: ["brands"] });
    },
  });
}

export function useUpdateBrand() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: {
      id: string; name?: string; slug?: string; logoUrl?: string; description?: string; website?: string;
      isActive?: boolean; isFeatured?: boolean; sortOrder?: number;
    }) => api.patch<AdminBrand>(`/catalog/brands/${id}`, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin", "brands"] });
      void qc.invalidateQueries({ queryKey: ["brands"] });
    },
  });
}

export function useDeleteBrand() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/catalog/brands/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin", "brands"] });
      void qc.invalidateQueries({ queryKey: ["brands"] });
    },
  });
}
