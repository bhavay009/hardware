# Phase 1.3 — User Flows

Six roles, each with a distinct entry point and home surface.

| Role | Entry | Home surface |
|---|---|---|
| Customer | Storefront `/` | Catalogue, orders, credit statement |
| Sales Manager | `/admin` | Orders queue, quotations, customers |
| Warehouse Staff | `/warehouse` (PWA, scanner-first) | Pick lists, GRN, stock counts |
| Delivery Partner | `/delivery` (PWA, mobile-only) | Today's route, OTP delivery |
| Admin | `/admin` | Analytics dashboard, full ERP |
| Super Admin | `/platform` | Tenants, plans, feature flags |

---

## 1. Customer — first purchase (retail path)

```mermaid
flowchart TD
    A[Landing page] --> B{Search / browse}
    B -->|text, voice, or image| C[Search results + facets]
    C --> D[Product page]
    D --> E{In stock?}
    E -->|Yes| F[Add to cart]
    E -->|No| G[Notify-me + show alternatives]
    F --> H[Cart review]
    H --> I{Registered?}
    I -->|No| J[Register: phone + OTP]
    I -->|Yes| K[Login]
    J --> L[Checkout]
    K --> L
    L --> M[Select / add delivery address]
    M --> N[Delivery slot + charge computed by pincode]
    N --> O{Payment method}
    O -->|Online| P[Razorpay order → verify signature]
    O -->|COD| Q[Order placed, PENDING]
    O -->|Credit| R{Credit limit available?}
    R -->|Yes| S[Order placed on account]
    R -->|No| T[Blocked → contact sales]
    P --> U[Stock reserved · GST invoice generated · notifications fan out]
    Q --> U
    S --> U
    U --> V[Order tracking page]
```

**Critical detail:** stock is **reserved** at order placement and **deducted** at dispatch.
Reservations expire after 30 minutes for unpaid online orders, releasing the stock. This is
the single most common source of overselling bugs, so it is a state machine, not a counter.

---

## 2. Customer — repeat contractor path (the revenue path)

```mermaid
flowchart LR
    A[Login] --> B[Order history]
    B --> C[Reorder — clones prior cart]
    C --> D{Prices changed?}
    D -->|Yes| E[Show diff, require explicit accept]
    D -->|No| F[Straight to checkout]
    E --> F
    F --> G[Pay on account / credit]
    G --> H[Added to outstanding ledger]

    A --> I[Upload BOQ / tender PDF or Excel]
    I --> J[AI extracts line items]
    J --> K[Match to SKUs with confidence score]
    K --> L[Human reviews unmatched lines]
    L --> M[Quotation generated]
    M --> N{Customer accepts?}
    N -->|Yes| O[Quotation → Order]
    N -->|Negotiate| P[Sales manager revises → new version]
```

The BOQ flow is the product's sharpest edge: a contractor pastes a 200-line tender document
and gets a priced quotation in under a minute instead of an afternoon.

---

## 3. Sales Manager — order → cash

```mermaid
stateDiagram-v2
    [*] --> PENDING: order placed
    PENDING --> CONFIRMED: payment verified / credit approved
    PENDING --> CANCELLED: customer or timeout
    CONFIRMED --> PACKED: warehouse picks + packs
    PACKED --> DISPATCHED: assigned to delivery partner
    DISPATCHED --> DELIVERED: OTP verified at site
    DELIVERED --> RETURN_REQUESTED: within return window
    RETURN_REQUESTED --> RETURNED: goods received back
    RETURNED --> REFUNDED: refund issued
    CONFIRMED --> CANCELLED: with stock release
    DELIVERED --> [*]
    REFUNDED --> [*]
    CANCELLED --> [*]
```

Every transition writes an `OrderStatusHistory` row (who, when, why) and an `AuditLog`
entry. Illegal transitions are rejected by the service layer, not the UI.

---

## 4. Warehouse Staff — inbound and outbound

**Inbound (goods received):**
`Purchase Order` → supplier delivers → scan/enter each line → `GoodsReceipt` created →
quantities may differ from PO (short supply is normal) → discrepancy flagged →
`StockMovement(PURCHASE_IN)` per batch → `StockItem` cache updated → supplier invoice
recorded against payables.

**Outbound (picking):**
Confirmed orders → pick list grouped by warehouse aisle → scan barcode/QR per item →
mismatch blocks the pick → order marked `PACKED` → `StockMovement(SALE_OUT)` on dispatch.

**Also owns:** stock transfers between warehouses (two-sided movement, in-transit state),
stock adjustments (damage/theft/count correction — always requires a reason code and is
audit-logged), and cycle counts.

---

## 5. Delivery Partner — mobile PWA

```mermaid
flowchart TD
    A[Login] --> B[Today's assigned deliveries, route-ordered]
    B --> C[Open delivery → address, contact, items, amount due]
    C --> D[Navigate — deep-link to maps]
    D --> E[Arrive → mark ARRIVED, GPS captured]
    E --> F{Payment due on delivery?}
    F -->|COD| G[Collect cash/UPI → record]
    F -->|Prepaid/Credit| H[Skip]
    G --> I[Customer receives OTP by SMS]
    H --> I
    I --> J{OTP correct?}
    J -->|Yes| K[DELIVERED + optional photo proof]
    J -->|No| L[Retry ×3 → then FAILED with reason]
    K --> M[Next delivery]
```

OTP is the proof-of-delivery mechanism — it replaces a paper signature and is what makes
disputes resolvable.

---

## 6. Admin — daily loop

Morning: dashboard (today's sales, orders by status, low-stock alerts, overdue payments).
Through the day: approve credit exceptions, approve purchase orders, resolve returns.
Month-end: GST report (GSTR-1 data), profit report by category, supplier payables ageing,
customer receivables ageing.

## 7. Super Admin (SaaS)

Provision tenant → assign plan → seed default categories/tax rates → set feature flags →
monitor per-tenant usage against plan limits (products, orders/month, AI credits, storage).

---

## 8. Cross-cutting: notifications

Every meaningful event fans out through one `NotificationService` with per-channel
adapters (Email, SMS, WhatsApp, Web Push) and per-tenant, per-customer channel preferences.

| Event | Customer | Staff |
|---|---|---|
| Order placed | Email + SMS + WhatsApp | Push to sales |
| Order dispatched | SMS + WhatsApp (with tracking link) | — |
| Delivery OTP | SMS | — |
| Payment received | Email + WhatsApp | — |
| Low stock | — | Push + email to admin |
| Credit limit 80% reached | Email | Push to sales |
| Payment overdue | SMS + WhatsApp | Push to sales |
