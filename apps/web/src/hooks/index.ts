"use client";

import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationOptions,
} from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";
import type {
  AuthResponse,
  Brand,
  CartView,
  Category,
  DeliveryCheckResult,
  OrderDetail,
  OrderSummary,
  Page,
  ProductCard,
  QuoteRequestInput,
  QuoteRequestResult,
  Testimonial,
} from "@/lib/types";
import { FALLBACK_BRANDS, FALLBACK_CATEGORIES, fallbackProducts } from "@/data/fallback-catalog";

/**
 * Query keys are declared in one place and always structured
 * `[domain, scope, params]`, so an invalidation can target exactly what changed
 * — `["cart"]` wipes the cart, `["orders"]` wipes every order query — without
 * anyone having to remember the string a hook used.
 */
export const qk = {
  cart: ["cart"] as const,
  products: (params?: Record<string, unknown>) => ["products", "list", params ?? {}] as const,
  product: (slug: string) => ["products", "detail", slug] as const,
  categories: ["categories"] as const,
  brands: ["brands"] as const,
  orders: (params?: Record<string, unknown>) => ["orders", "list", params ?? {}] as const,
  order: (id: string) => ["orders", "detail", id] as const,
  testimonials: (featuredOnly?: boolean) => ["testimonials", { featuredOnly: featuredOnly ?? false }] as const,
  deliveryCheck: (pincode: string) => ["delivery-areas", "check", pincode] as const,
};

/* ── Catalogue ──────────────────────────────────────────────────────────── */

export function useProducts(params: Record<string, string | number | undefined>) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") qs.set(k, String(v));
  }

  return useQuery({
    queryKey: qk.products(params),
    queryFn: async () => {
      try {
        return await api.get<Page<ProductCard>>(`/catalog/products?${qs.toString()}`);
      } catch {
        return fallbackProducts(params);
      }
    },
    // Keeps the previous page rendered while the next one loads, so changing a
    // filter dims the grid instead of collapsing it to a spinner.
    placeholderData: (prev) => prev,
  });
}

export function useCategories() {
  return useQuery({
    queryKey: qk.categories,
    queryFn: async () => {
      try {
        return await api.get<{ data: Category[] }>("/catalog/categories");
      } catch {
        return { data: FALLBACK_CATEGORIES };
      }
    },
    staleTime: 10 * 60_000, // categories change rarely
  });
}

export function useBrands() {
  return useQuery({
    queryKey: qk.brands,
    queryFn: async () => {
      try {
        return await api.get<{ data: Brand[] }>("/catalog/brands");
      } catch {
        return { data: FALLBACK_BRANDS };
      }
    },
    staleTime: 10 * 60_000,
  });
}

/* ── Testimonials ───────────────────────────────────────────────────────── */

export function useTestimonials(featuredOnly = false) {
  return useQuery({
    queryKey: qk.testimonials(featuredOnly),
    queryFn: () =>
      api.get<{ data: Testimonial[] }>(
        `/testimonials${featuredOnly ? "?featured=true" : ""}`,
        { anonymous: true },
      ),
    staleTime: 10 * 60_000,
  });
}

/* ── Delivery ───────────────────────────────────────────────────────────── */

export function useCheckDelivery() {
  return useMutation({
    mutationFn: (pincode: string) =>
      api.get<DeliveryCheckResult>(`/delivery-areas/check?pincode=${encodeURIComponent(pincode)}`, {
        anonymous: true,
      }),
  });
}

/* ── Quote requests ─────────────────────────────────────────────────────── */

export function useSubmitQuoteRequest() {
  return useMutation({
    mutationFn: (input: QuoteRequestInput) =>
      api.post<QuoteRequestResult>("/quote-requests", input, { anonymous: true }),
  });
}

/* ── Cart ───────────────────────────────────────────────────────────────── */

export function useCart() {
  const isAuthed = useAuthStore((s) => s.accessToken !== null);
  const isReady = useAuthStore((s) => s.isReady);

  return useQuery({
    queryKey: qk.cart,
    queryFn: () => api.get<CartView>("/cart"),
    // Anonymous carts are a Phase 5 feature; until then the cart only exists
    // for a signed-in customer, and `isReady` avoids a 401 flash on first load.
    enabled: isReady && isAuthed,
    staleTime: 0, // prices and availability must always be live at the cart
  });
}

export function useAddToCart() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { variantId: string; quantity: number }) =>
      api.post<CartView>("/cart/items", input),
    // The response *is* the new cart, so seed the cache directly rather than
    // invalidating and paying for a second round trip.
    onSuccess: (cart) => qc.setQueryData(qk.cart, cart),
  });
}

export function useUpdateCartItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ variantId, quantity }: { variantId: string; quantity: number }) =>
      api.patch<CartView>(`/cart/items/${variantId}`, { quantity }),
    onSuccess: (cart) => qc.setQueryData(qk.cart, cart),
  });
}

export function useRemoveCartItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (variantId: string) => api.delete<CartView>(`/cart/items/${variantId}`),
    onSuccess: (cart) => qc.setQueryData(qk.cart, cart),
  });
}

/* ── Orders ─────────────────────────────────────────────────────────────── */

export function useOrders(params: Record<string, string | undefined> = {}) {
  const isAuthed = useAuthStore((s) => s.accessToken !== null);
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v);

  return useQuery({
    queryKey: qk.orders(params),
    queryFn: () => api.get<Page<OrderSummary>>(`/orders?${qs.toString()}`),
    enabled: isAuthed,
  });
}

export function useOrder(id: string) {
  const isAuthed = useAuthStore((s) => s.accessToken !== null);
  return useQuery({
    queryKey: qk.order(id),
    queryFn: () => api.get<OrderDetail>(`/orders/${id}`),
    enabled: isAuthed && Boolean(id),
  });
}

export interface PlaceOrderInput {
  shippingAddressId: string;
  billingAddressId?: string;
  paymentMethod: string;
  customerNotes?: string;
}

export function usePlaceOrder(
  options?: UseMutationOptions<OrderDetail, Error, PlaceOrderInput>,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: PlaceOrderInput) => api.post<OrderDetail>("/orders", input),
    ...options,
    onSuccess: (order, vars, ctx, mutation) => {
      // The server clears the cart when checking out from it; mirror that here
      // so the header badge does not keep showing a stale count.
      qc.setQueryData(qk.cart, undefined);
      void qc.invalidateQueries({ queryKey: ["cart"] });
      void qc.invalidateQueries({ queryKey: ["orders"] });
      options?.onSuccess?.(order, vars, ctx, mutation);
    },
  });
}

export function useCancelOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api.post<OrderDetail>(`/orders/${id}/cancel`, { reason }),
    onSuccess: (order) => {
      qc.setQueryData(qk.order(order.id), order);
      void qc.invalidateQueries({ queryKey: ["orders", "list"] });
    },
  });
}

/* ── Auth ───────────────────────────────────────────────────────────────── */

export function useLogin() {
  const setSession = useAuthStore((s) => s.setSession);
  const qc = useQueryClient();

  return useMutation({
    mutationFn: (input: { tenantId: string; identifier: string; password: string }) =>
      api.post<AuthResponse>("/auth/login", input, { anonymous: true }),
    onSuccess: (session) => {
      setSession(session);
      // Clear everything: the previous cache may hold another user's cart and
      // orders, and showing those to the new session would be a data leak.
      qc.clear();
    },
  });
}

export function useRegister() {
  const setSession = useAuthStore((s) => s.setSession);
  return useMutation({
    mutationFn: (input: {
      tenantId: string;
      email?: string;
      phone?: string;
      password: string;
      firstName: string;
      lastName?: string;
    }) => api.post<AuthResponse>("/auth/register", input, { anonymous: true }),
    onSuccess: (session) => setSession(session),
  });
}

export function useLogout() {
  const clear = useAuthStore((s) => s.clear);
  const qc = useQueryClient();
  const router = useRouter();

  return useMutation({
    mutationFn: () => api.post<void>("/auth/logout"),
    // Clear local state even if the network call fails — the user asked to be
    // signed out, and leaving them signed in because a request timed out is
    // both surprising and unsafe on a shared machine.
    onSettled: () => {
      clear();
      qc.clear();
      router.push("/");
    },
  });
}
