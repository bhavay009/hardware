/**
 * API response types.
 *
 * Hand-written for Phase 4. These duplicate shapes the API already knows, which
 * is a real cost — the intended fix is a shared `packages/contracts` exporting
 * Zod schemas that both sides import, so the types are generated from one
 * source. That refactor is scoped for Phase 5, when the admin surface doubles
 * the number of shapes and the duplication starts to actually hurt.
 */

export interface Page<T> {
  data: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface ProductCard {
  id: string;
  name: string;
  slug: string;
  shortDescription: string | null;
  brand: { id: string; name: string; slug: string } | null;
  category: { id: string; name: string; slug: string };
  image: { url: string; altText: string | null; blurDataUrl: string | null } | null;
  rating: { average: number; count: number };
  price: { sellingPrice: number; mrp: number; unit: string } | null;
  defaultVariantId: string | null;
  inStock: boolean;
}

export interface ProductVariantDetail {
  id: string;
  sku: string;
  name: string;
  barcode: string | null;
  mrp: number;
  sellingPrice: number;
  unit: string;
  minOrderQuantity: string;
  maxOrderQuantity: string | null;
  stepQuantity: string;
  weightKg: string | null;
  attributes: Record<string, unknown>;
  isDefault: boolean;
  inStock: boolean;
  availableQuantity: string;
}

export interface ProductDetail {
  id: string;
  name: string;
  slug: string;
  shortDescription: string | null;
  description: string | null;
  hsnCode: string | null;
  ratingAverage: number;
  ratingCount: number;
  brand: { id: string; name: string; slug: string } | null;
  category: { id: string; name: string; slug: string };
  taxRate: { ratePercent: string; cessPercent: string } | null;
  images: Array<{ id: string; url: string; altText: string | null; blurDataUrl: string | null }>;
  specifications: Array<{ id: string; groupName: string | null; name: string; value: string; unit: string | null }>;
  variants: ProductVariantDetail[];
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  imageUrl: string | null;
  iconName: string | null;
  parentId: string | null;
  depth: number;
  path: string;
  _count: { products: number };
}

export interface Brand {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
}

export interface CartLine {
  variantId: string;
  sku: string;
  productName: string;
  productSlug: string;
  variantName: string;
  image: string | null;
  unit: string;
  quantity: string;
  unitPrice: number;
  mrp: number;
  lineTotal: number;
  priceSource: "TIER_ENTRY" | "TIER_DEFAULT" | "PROMOTION" | "LIST";
  availableQuantity: string;
  isOutOfStock: boolean;
  exceedsAvailable: boolean;
  priceChanged: boolean;
  priceAtAdd: number;
}

export interface CartView {
  cartId: string;
  lines: CartLine[];
  summary: {
    itemCount: number;
    subtotal: number;
    estimatedTax: number;
    estimatedTotal: number;
  };
  hasBlockingIssues: boolean;
}

export type OrderStatus =
  | "DRAFT" | "PENDING" | "CONFIRMED" | "PACKED" | "DISPATCHED"
  | "DELIVERED" | "CANCELLED" | "RETURN_REQUESTED" | "RETURNED" | "REFUNDED";

export type PaymentMethod =
  | "ONLINE" | "CASH_ON_DELIVERY" | "CREDIT" | "BANK_TRANSFER" | "CHEQUE" | "UPI" | "CASH";

export interface OrderSummary {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: string;
  paymentMethod: PaymentMethod;
  totalAmount: number;
  createdAt: string;
  expectedDeliveryAt: string | null;
  _count: { items: number };
}

export interface OrderItem {
  id: string;
  variantId: string;
  productName: string;
  variantName: string;
  sku: string;
  unit: string;
  imageUrl: string | null;
  quantity: string;
  unitPrice: number;
  mrp: number;
  discountAmount: number;
  taxAmount: number;
  totalAmount: number;
}

export interface OrderDetail extends Omit<OrderSummary, "_count"> {
  subtotal: number;
  discountAmount: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  taxAmount: number;
  shippingAmount: number;
  roundOffAmount: number;
  paidAmount: number;
  customerNotes: string | null;
  addressSnapshot: {
    shipping?: AddressSnapshot;
    billing?: AddressSnapshot;
  } | null;
  items: OrderItem[];
  statusHistory: Array<{
    id: string;
    fromStatus: OrderStatus | null;
    toStatus: OrderStatus;
    notes: string | null;
    createdAt: string;
  }>;
  invoices: Array<{ id: string; invoiceNumber: string; totalAmount: number; pdfUrl: string | null }>;
  payments: Array<{ id: string; method: string; status: string; amount: number; paidAt: string | null }>;
}

export interface AddressSnapshot {
  contactName: string;
  contactPhone: string;
  line1: string;
  line2: string | null;
  city: string;
  state: string;
  stateCode: string;
  pincode: string;
}

export interface AuthResponse {
  accessToken: string;
  user: {
    id: string;
    firstName: string;
    lastName: string | null;
    email: string | null;
    phone: string | null;
  };
  membership: {
    id: string;
    tenantId: string;
    role: string;
    permissions: string[];
  };
}

/* ── Testimonials ───────────────────────────────────────────────────────── */

export interface Testimonial {
  id: string;
  quote: string;
  authorName: string;
  authorRole: string | null;
  authorCompany: string | null;
  isFeatured: boolean;
  sortOrder: number;
  isActive: boolean;
}

/* ── Delivery areas ─────────────────────────────────────────────────────── */

export interface DeliveryArea {
  id: string;
  pincode: string;
  label: string | null;
  isActive: boolean;
  deliveryChargePaise: number;
}

export interface DeliveryCheckResult {
  available: boolean;
  area: { pincode: string; label: string | null; deliveryChargePaise: number } | null;
}

/* ── Quote requests (the public quote-builder / bulk-order submission) ───── */

export interface QuoteRequestItemInput {
  variantId?: string;
  description: string;
  quantity: number;
  unit?: string;
}

export interface QuoteRequestInput {
  leadName: string;
  leadPhone: string;
  leadEmail?: string;
  siteAddress: string;
  pincode?: string;
  company?: string;
  isBulkEnquiry?: boolean;
  notes?: string;
  items: QuoteRequestItemInput[];
}

export interface QuoteRequestResult {
  id: string;
  quotationNumber: string;
  status: string;
}
