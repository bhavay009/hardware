import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { PaymentMethod } from "@prisma/client";
import express from "express";
import {
  aiRateLimit,
  asyncHandler,
  authRateLimit,
  authenticate,
  authorize,
  optionalAuthenticate,
  validate,
  writeRateLimit,
} from "@/middleware";
import { PERMISSIONS } from "@/shared/permissions";
import * as auth from "@/modules/auth/auth.controller";
import * as catalog from "@/modules/catalog/catalog.controller";
import * as cart from "@/modules/cart/cart.controller";
import * as order from "@/modules/order/order.controller";
import * as address from "@/modules/customer/address.controller";
import * as admin from "@/modules/analytics/admin.controller";
import * as ai from "@/modules/ai/ai.controller";
import * as payments from "@/modules/payment/payment.service";
import * as testimonial from "@/modules/marketing/testimonial.controller";
import * as deliveryArea from "@/modules/delivery/delivery-area.controller";
import * as quoteRequest from "@/modules/quotation/quote-request.controller";
import { UnauthorizedError } from "@/lib/errors";

/**
 * Route table.
 *
 * Kept in one file on purpose: the complete authentication and authorisation
 * surface of the API is auditable by reading a single screen. Scattering routes
 * across modules is how an endpoint quietly ships without an `authorize()`.
 */

export const apiRouter = Router();

/* ── Auth ───────────────────────────────────────────────────────────────── */

const authRouter = Router();
authRouter.post("/register", authRateLimit, validate({ body: auth.registerSchema }), asyncHandler(auth.register));
authRouter.post("/login", authRateLimit, validate({ body: auth.loginSchema }), asyncHandler(auth.login));
authRouter.post("/refresh", authRateLimit, asyncHandler(auth.refresh));
authRouter.post("/logout", asyncHandler(auth.logout));
authRouter.post("/logout-all", authenticate, asyncHandler(auth.logoutAll));
authRouter.get("/me", authenticate, auth.me);
apiRouter.use("/auth", authRouter);

/* ── Catalogue (public reads) ───────────────────────────────────────────── */

const catalogRouter = Router();
catalogRouter.get(
  "/products",
  optionalAuthenticate,
  validate({ query: catalog.listProductsSchema }),
  asyncHandler(catalog.listProducts),
);
catalogRouter.get(
  "/products/:slug",
  optionalAuthenticate,
  validate({ params: catalog.productParamsSchema }),
  asyncHandler(catalog.getProductBySlug),
);
catalogRouter.get("/categories", optionalAuthenticate, asyncHandler(catalog.listCategories));
catalogRouter.get("/brands", optionalAuthenticate, asyncHandler(catalog.listBrands));

catalogRouter.post(
  "/products",
  authenticate,
  authorize(PERMISSIONS.PRODUCT_WRITE),
  writeRateLimit,
  validate({ body: catalog.createProductSchema }),
  asyncHandler(catalog.createProduct),
);

// Brand admin CRUD
catalogRouter.post(
  "/brands",
  authenticate,
  authorize(PERMISSIONS.BRAND_WRITE),
  writeRateLimit,
  validate({ body: catalog.createBrandSchema }),
  asyncHandler(catalog.createBrand),
);
catalogRouter.patch(
  "/brands/:id",
  authenticate,
  authorize(PERMISSIONS.BRAND_WRITE),
  writeRateLimit,
  validate({ params: catalog.brandParamsSchema, body: catalog.updateBrandSchema }),
  asyncHandler(catalog.updateBrand),
);
catalogRouter.delete(
  "/brands/:id",
  authenticate,
  authorize(PERMISSIONS.BRAND_WRITE),
  writeRateLimit,
  validate({ params: catalog.brandParamsSchema }),
  asyncHandler(catalog.deleteBrand),
);
apiRouter.use("/catalog", catalogRouter);

/* ── Cart ───────────────────────────────────────────────────────────────── */

const cartRouter = Router();
cartRouter.use(authenticate);
cartRouter.get("/", asyncHandler(cart.getCart));
cartRouter.post("/items", validate({ body: cart.addItemSchema }), asyncHandler(cart.addItem));
cartRouter.patch(
  "/items/:variantId",
  validate({ params: cart.itemParamsSchema, body: cart.updateItemSchema }),
  asyncHandler(cart.updateItem),
);
cartRouter.delete(
  "/items/:variantId",
  validate({ params: cart.itemParamsSchema }),
  asyncHandler(cart.removeItem),
);
cartRouter.delete("/", asyncHandler(cart.clearCart));
apiRouter.use("/cart", cartRouter);

/* ── Addresses ──────────────────────────────────────────────────────────── */

const addressRouter = Router();
addressRouter.use(authenticate);
addressRouter.get("/", asyncHandler(address.listAddresses));
addressRouter.post(
  "/",
  writeRateLimit,
  validate({ body: address.createAddressSchema }),
  asyncHandler(address.createAddress),
);
addressRouter.delete(
  "/:id",
  validate({ params: address.addressParamsSchema }),
  asyncHandler(address.deleteAddress),
);
apiRouter.use("/addresses", addressRouter);

/* ── Orders ─────────────────────────────────────────────────────────────── */

const orderRouter = Router();
orderRouter.use(authenticate);

orderRouter.post(
  "/",
  authorize(PERMISSIONS.ORDER_CREATE),
  writeRateLimit,
  validate({ body: order.createOrderSchema }),
  asyncHandler(order.createOrder),
);
orderRouter.get("/", validate({ query: order.listOrdersSchema }), asyncHandler(order.listOrders));
orderRouter.get("/:id", validate({ params: order.orderParamsSchema }), asyncHandler(order.getOrder));

orderRouter.post(
  "/:id/confirm",
  authorize(PERMISSIONS.ORDER_UPDATE),
  validate({ params: order.orderParamsSchema }),
  asyncHandler(order.confirmOrder),
);
orderRouter.post(
  "/:id/pack",
  authorize(PERMISSIONS.ORDER_FULFIL),
  validate({ params: order.orderParamsSchema }),
  asyncHandler(order.packOrder),
);
orderRouter.post(
  "/:id/dispatch",
  authorize(PERMISSIONS.ORDER_FULFIL),
  validate({ params: order.orderParamsSchema }),
  asyncHandler(order.dispatchOrder),
);
// No authorize() here by design: the handler itself decides, because a customer
// may cancel their own PENDING order while staff may cancel any order.
orderRouter.post(
  "/:id/cancel",
  validate({ params: order.orderParamsSchema, body: order.cancelOrderSchema }),
  asyncHandler(order.cancelOrder),
);
apiRouter.use("/orders", orderRouter);

/* ── Payments ───────────────────────────────────────────────────────────── */

const paymentRouter = Router();
paymentRouter.use(authenticate);

const createGatewayOrderSchema = z.object({ orderId: z.string().uuid() });
const verifySchema = z.object({
  razorpayOrderId: z.string().min(1),
  razorpayPaymentId: z.string().min(1),
  razorpaySignature: z.string().min(1),
});
const manualPaymentSchema = z.object({
  orderId: z.string().uuid(),
  amount: z.number().int().positive(),
  method: z.nativeEnum(PaymentMethod),
  referenceNumber: z.string().max(80).optional(),
});

paymentRouter.post(
  "/gateway-order",
  writeRateLimit,
  validate({ body: createGatewayOrderSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw new UnauthorizedError();
    const { orderId } = req.body as z.infer<typeof createGatewayOrderSchema>;
    res.json(
      await payments.createGatewayOrder({
        tenantId: req.auth.tenantId,
        orderId,
        membershipId: req.auth.membershipId,
      }),
    );
  }),
);

paymentRouter.post(
  "/verify",
  validate({ body: verifySchema }),
  asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw new UnauthorizedError();
    const body = req.body as z.infer<typeof verifySchema>;
    res.json(await payments.verifyPaymentSignature({ tenantId: req.auth.tenantId, ...body }));
  }),
);

paymentRouter.post(
  "/manual",
  authorize(PERMISSIONS.PAYMENT_RECORD),
  validate({ body: manualPaymentSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    if (!req.auth) throw new UnauthorizedError();
    const body = req.body as z.infer<typeof manualPaymentSchema>;
    res.status(201).json(
      await payments.recordManualPayment({
        tenantId: req.auth.tenantId,
        membershipId: req.auth.membershipId,
        ...body,
      }),
    );
  }),
);
apiRouter.use("/payments", paymentRouter);

/* ── Admin: dashboard, inventory, procurement, reports ──────────────────────
   Every route here is permission-gated. The whole admin authorisation surface
   is visible in this block. */

const adminRouter = Router();
adminRouter.use(authenticate);

adminRouter.get(
  "/dashboard",
  authorize(PERMISSIONS.REPORT_SALES),
  validate({ query: admin.dashboardQuerySchema }),
  asyncHandler(admin.getDashboard),
);

// Inventory
adminRouter.get(
  "/inventory",
  authorize(PERMISSIONS.STOCK_READ),
  validate({ query: admin.inventoryQuerySchema }),
  asyncHandler(admin.listInventory),
);
adminRouter.post(
  "/inventory/adjust",
  authorize(PERMISSIONS.STOCK_ADJUST),
  writeRateLimit,
  validate({ body: admin.adjustStockSchema }),
  asyncHandler(admin.adjustStock),
);
adminRouter.get("/warehouses", authorize(PERMISSIONS.STOCK_READ), asyncHandler(admin.listWarehouses));

// Suppliers
adminRouter.get("/suppliers", authorize(PERMISSIONS.SUPPLIER_READ), asyncHandler(admin.listSuppliers));
adminRouter.post(
  "/suppliers",
  authorize(PERMISSIONS.SUPPLIER_WRITE),
  validate({ body: admin.createSupplierSchema }),
  asyncHandler(admin.createSupplier),
);

// Purchase orders
adminRouter.get(
  "/purchase-orders",
  authorize(PERMISSIONS.SUPPLIER_READ),
  validate({ query: admin.listPurchaseOrdersSchema }),
  asyncHandler(admin.listPurchaseOrders),
);
adminRouter.post(
  "/purchase-orders",
  authorize(PERMISSIONS.PURCHASE_ORDER_WRITE),
  writeRateLimit,
  validate({ body: admin.createPurchaseOrderSchema }),
  asyncHandler(admin.createPurchaseOrder),
);
adminRouter.post(
  "/purchase-orders/:id/status",
  authorize(PERMISSIONS.PURCHASE_ORDER_APPROVE),
  validate({ params: admin.poParamsSchema, body: admin.poTransitionSchema }),
  asyncHandler(admin.transitionPurchaseOrder),
);

// Goods receipt — the inbound half of the stock ledger
adminRouter.post(
  "/goods-receipts",
  authorize(PERMISSIONS.GOODS_RECEIPT_WRITE),
  writeRateLimit,
  validate({ body: admin.createGoodsReceiptSchema }),
  asyncHandler(admin.createGoodsReceipt),
);

// Customers
adminRouter.get(
  "/customers",
  authorize(PERMISSIONS.CUSTOMER_READ),
  // Query validation is not optional even when the params look harmless: without
  // it the pagination defaults never apply and `take` reaches Prisma undefined.
  validate({ query: admin.customersQuerySchema }),
  asyncHandler(admin.listCustomers),
);

// Reports
adminRouter.get(
  "/reports/gst",
  authorize(PERMISSIONS.REPORT_GST),
  validate({ query: admin.reportRangeSchema }),
  asyncHandler(admin.gstReport),
);
adminRouter.get(
  "/reports/inventory",
  authorize(PERMISSIONS.REPORT_INVENTORY),
  asyncHandler(admin.inventoryReport),
);
adminRouter.get(
  "/reports/receivables",
  authorize(PERMISSIONS.CREDIT_MANAGE),
  asyncHandler(admin.receivablesReport),
);

apiRouter.use("/admin", adminRouter);

/* ── AI ─────────────────────────────────────────────────────────────────────
   Every AI route is metered by `aiRateLimit` (per user, not per IP) because
   each call costs real money — this is the one bucket where the limit protects
   the business, not just the servers.

   Search, chat and image search allow anonymous storefront visitors; anything
   that writes requires a session. */

const aiRouter = Router();

aiRouter.post(
  "/search",
  optionalAuthenticate,
  aiRateLimit,
  validate({ body: ai.aiSearchSchema }),
  asyncHandler(ai.search),
);

aiRouter.post(
  "/chat",
  optionalAuthenticate,
  aiRateLimit,
  validate({ body: ai.chatSchema }),
  asyncHandler(ai.chat),
);

aiRouter.post(
  "/image-search",
  optionalAuthenticate,
  aiRateLimit,
  // Photos from a phone are bigger than the global 1mb JSON limit.
  express.json({ limit: "12mb" }),
  validate({ body: ai.imageSearchSchema }),
  asyncHandler(ai.imageSearch),
);

aiRouter.post(
  "/voice-order",
  authenticate,
  aiRateLimit,
  validate({ body: ai.voiceOrderSchema }),
  asyncHandler(ai.voiceOrder),
);

// The human confirmation step. Deliberately a normal write endpoint, not an AI
// one — this is where a proposal becomes real state.
aiRouter.post(
  "/accept-draft",
  authenticate,
  writeRateLimit,
  validate({ body: ai.acceptDraftSchema }),
  asyncHandler(ai.acceptDraftCart),
);

// Raw file body: simpler than multipart for a single-file endpoint, and avoids
// a parser dependency for one route.
aiRouter.post(
  "/boq",
  authenticate,
  authorize(PERMISSIONS.QUOTATION_WRITE),
  aiRateLimit,
  express.raw({
    type: [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.ms-excel",
      "text/csv",
      "text/plain",
    ],
    limit: "32mb",
  }),
  asyncHandler(ai.uploadBoq),
);

apiRouter.use("/ai", aiRouter);

/* ── Quotations ─────────────────────────────────────────────────────────── */

const quotationRouter = Router();
quotationRouter.use(authenticate);

quotationRouter.get("/", authorize(PERMISSIONS.QUOTATION_READ), asyncHandler(ai.listQuotations));
quotationRouter.get(
  "/:id",
  authorize(PERMISSIONS.QUOTATION_READ),
  validate({ params: ai.quotationParamsSchema }),
  asyncHandler(ai.getQuotation),
);
quotationRouter.post(
  "/:id/lines/:lineId/confirm",
  authorize(PERMISSIONS.QUOTATION_WRITE),
  validate({ params: ai.quotationLineParamsSchema, body: ai.confirmLineSchema }),
  asyncHandler(ai.confirmQuotationLine),
);

apiRouter.use("/quotations", quotationRouter);

/* ── Testimonials ───────────────────────────────────────────────────────── */

const testimonialRouter = Router();
testimonialRouter.get(
  "/",
  optionalAuthenticate,
  validate({ query: testimonial.listTestimonialsSchema }),
  asyncHandler(testimonial.listTestimonials),
);
testimonialRouter.post(
  "/",
  authenticate,
  authorize(PERMISSIONS.TESTIMONIAL_WRITE),
  writeRateLimit,
  validate({ body: testimonial.createTestimonialSchema }),
  asyncHandler(testimonial.createTestimonial),
);
testimonialRouter.patch(
  "/:id",
  authenticate,
  authorize(PERMISSIONS.TESTIMONIAL_WRITE),
  writeRateLimit,
  validate({ params: testimonial.testimonialParamsSchema, body: testimonial.updateTestimonialSchema }),
  asyncHandler(testimonial.updateTestimonial),
);
testimonialRouter.delete(
  "/:id",
  authenticate,
  authorize(PERMISSIONS.TESTIMONIAL_WRITE),
  writeRateLimit,
  validate({ params: testimonial.testimonialParamsSchema }),
  asyncHandler(testimonial.deleteTestimonial),
);
apiRouter.use("/testimonials", testimonialRouter);

/* ── Delivery areas ─────────────────────────────────────────────────────── */

const deliveryAreaRouter = Router();
deliveryAreaRouter.get(
  "/check",
  optionalAuthenticate,
  validate({ query: deliveryArea.checkDeliverySchema }),
  asyncHandler(deliveryArea.checkDelivery),
);
deliveryAreaRouter.get(
  "/",
  authenticate,
  authorize(PERMISSIONS.DELIVERY_AREA_WRITE),
  asyncHandler(deliveryArea.listDeliveryAreas),
);
deliveryAreaRouter.post(
  "/",
  authenticate,
  authorize(PERMISSIONS.DELIVERY_AREA_WRITE),
  writeRateLimit,
  validate({ body: deliveryArea.createDeliveryAreaSchema }),
  asyncHandler(deliveryArea.createDeliveryArea),
);
deliveryAreaRouter.patch(
  "/:id",
  authenticate,
  authorize(PERMISSIONS.DELIVERY_AREA_WRITE),
  writeRateLimit,
  validate({ params: deliveryArea.deliveryAreaParamsSchema, body: deliveryArea.updateDeliveryAreaSchema }),
  asyncHandler(deliveryArea.updateDeliveryArea),
);
deliveryAreaRouter.delete(
  "/:id",
  authenticate,
  authorize(PERMISSIONS.DELIVERY_AREA_WRITE),
  writeRateLimit,
  validate({ params: deliveryArea.deliveryAreaParamsSchema }),
  asyncHandler(deliveryArea.deleteDeliveryArea),
);
apiRouter.use("/delivery-areas", deliveryAreaRouter);

/* ── Quote requests ─────────────────────────────────────────────────────────
   The storefront's "get a quote" / bulk-enquiry form. Public and unauthenticated
   by design — this storefront's customers have no accounts — but rate-limited
   like any other anonymous write surface. */

const quoteRequestRouter = Router();
quoteRequestRouter.post(
  "/",
  optionalAuthenticate,
  writeRateLimit,
  validate({ body: quoteRequest.createQuoteRequestSchema }),
  asyncHandler(quoteRequest.createQuoteRequest),
);
apiRouter.use("/quote-requests", quoteRequestRouter);
