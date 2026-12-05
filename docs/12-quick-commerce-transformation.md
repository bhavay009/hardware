# Quick-commerce transformation record

Last updated: 27 November 2026

## Product decision

The existing platform is not being replaced. It already has the right low-cost architecture for a
single Indian hardware shop: Next.js, Express, PostgreSQL/Prisma, Redis-backed rate limits, a
transactional stock ledger, GST-aware orders and invoices, Razorpay verification, delivery areas,
quotations, admin analytics and role-based access. The transformation is therefore an incremental
change from a quote-led trade site to a mobile-first catalogue and ordering experience.

## Verified strengths

- Tenant isolation and role/permission middleware are already implemented.
- Product variants support configurable units, MOQ, quantity steps, price tiers and stock.
- Stock reservation/deduction uses database transactions; cancellation restores eligible stock.
- Payments verify gateway signatures and use idempotency protections.
- Delivery PIN codes, delivery charges, quotations, suppliers, purchasing, audit logs and admin
  reports already exist.
- Shop identity is centralised in `apps/web/src/config/shop.ts`; unknown legal/address data is blank
  rather than fabricated.

## Gaps found

1. The storefront currently centres on “request a quote”, despite working cart/order/payment APIs.
2. Guest checkout and anonymous cart are not wired to the UI.
3. Search is basic database substring/SKU matching; the richer synonym/search service exists but is
   not the default catalogue path.
4. Product/category administration is incomplete compared with order, inventory and purchasing
   administration. Image upload and CSV import/export are not yet complete.
5. Delivery areas support PIN code and charge, but operating hours, preparation windows, free
   delivery thresholds, minimum order value and heavy-item rules need schema and admin controls.
6. The order state model maps “packed/dispatched” to preparing/out-for-delivery, but ready-for-pickup
   needs an explicit customer-facing treatment.
7. Wishlist tables exist but there is no customer UI. Loyalty, referral, coupon and consented
   retention flows are not implemented.
8. Legal pages and production domain/address/contact configuration still require owner review.

## Public-experience research

Housie places location, delivery estimate, search and categories before marketing content. Product
pages expose variant selection, selling price/MRP/discount, stock state, bulk price tiers and a
persistent add-to-cart action. This reduces the number of decisions between “I need a part” and an
order. The main opportunity to improve is trust: delivery estimates must come from configured shop
hours, preparation time and zones rather than a universal speed claim.

The adopted experience principles are:

- location and search before brand storytelling;
- dense, scannable categories and real product shelves;
- local-language and job-description search terms;
- real availability and price data only;
- bulk/contractor paths visible without obstructing household purchases;
- delivery promises computed from store configuration;
- WhatsApp as a supported handoff, not an unofficial automation channel.

## Delivery phases

### Phase A — storefront conversion (in progress)

- Conversion-first homepage with product search and live PIN-code checker.
- Price, MRP, discount and unit information on product cards.
- Mobile navigation reworked around Home, Categories, Search/List and WhatsApp.
- Real catalogue shelves for popular/new products; no invented inventory.

### Phase B — transactional shopping

- Guest cart token, guest addresses and guest checkout.
- Delivery quote endpoint using zone, operating hours, preparation time and weight rules.
- Coupons, COD/store-pickup and Razorpay test checkout UI.
- Order confirmation, tracking, reorder and invoice download.

### Phase C — catalogue and shop operations

- Full product/category/variant admin, secure media upload and CSV import/export.
- Search synonym administration, Hinglish seed dictionary and no-result product requests.
- Delivery rules and operating-hours administration.

### Phase D — contractor and retention

- Contractor application/approval, GSTIN, negotiated tiers and controlled credit.
- Saved lists, repeat orders, material-list parsing and quotations.
- Wishlist, back-in-stock, loyalty/referral and consented campaigns.

### Phase E — launch hardening

- Legal review, production secrets, backup restore drill, observability and load testing.
- Mobile/device browser matrix, accessibility audit and measured Lighthouse run.
- Staged production rollout only after owner approval.

## Owner data required before launch

- Full postal address, delivery area PIN codes and map link.
- GSTIN and legal business name, if GST invoices are enabled.
- Actual operating hours, preparation times, minimum order and delivery thresholds.
- Bank/payment gateway and WhatsApp Business credentials (test mode until approved).
- Refund, cancellation, privacy and shipping terms reviewed by the owner/legal adviser.
- Production domain and current product/stock import.

