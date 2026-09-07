# Phase 3 — Backend

Implementation: [`apps/api`](../apps/api)

---

## 1. What was verified, not just written

Every claim below was executed against a real PostgreSQL 15 database, not inferred
from types.

```
✓ tsc --noEmit                    0 errors
✓ prisma migrate                  70 tables applied
✓ API boots, /health responds
✓ register → login → /me          returns correct role + permission set
✓ RBAC                            customer POST /catalog/products → 403 product:write
✓ unauthenticated                 GET /cart → 401
✓ Zod validation                  negative quantity → 422 with field-level issues
✓ cart                            live pricing, availability, price-drift flag
✓ order lifecycle                 PENDING → CONFIRMED → PACKED → DISPATCHED
✓ GST split                       ₹3,950 @ 18% intra-state → CGST 35550 + SGST 35550 paise, IGST 0
✓ invoice                         INV/2026-27/00001, isInterState=false, amount in words
✓ gapless numbering               double-confirm rejected; invoice count stays 1
✓ stock reservation               qty 1000 unchanged, reserved 10, version 0→1
✓ stock deduction                 on dispatch: qty 990, reserved 0
✓ LEDGER INVARIANT                cached quantity == SUM(movements) at every step
✓ margin capture                  costPriceAtSale 35000 written from consumed batch
✓ audit trail                     order.created / confirmed / packed / dispatched
✓ status history                  every transition recorded with actor
✓ oversell guard                  5,000 bags against 990 available → rejected
```

### Three real bugs the run caught that types did not

1. **`pino-pretty` was referenced but never declared as a dependency.** The process
   crashed on boot. A build and a typecheck both passed happily.
2. **Raw SQL used snake_case column names.** Prisma maps *table* names to snake_case
   via `@@map` but leaves *columns* camelCase, and Postgres folds unquoted identifiers
   to lowercase. Every `FOR UPDATE` lock and the invoice-number allocator would have
   thrown at runtime. Fixed by double-quoting identifiers.
3. **No `/pack` endpoint existed.** The state machine requires
   `CONFIRMED → PACKED → DISPATCHED`, so the lifecycle could not be completed through
   the API at all. The state table and the route table had silently drifted.

A fourth issue was found in the seed rather than the code: it inserted a `stock_items`
row directly, bypassing the ledger, so the invariant read as violated from birth. That
is exactly the drift the nightly reconciliation job is designed to catch — it just
found it on day one instead.

---

## 2. Layering

```
Route  →  Middleware  →  Controller  →  Service  →  Prisma
          authn/authz    parse,         business
          validate,      delegate,      rules,
          rate limit     serialise      transactions
```

Enforced rules:

- **Controllers contain no business logic.** They parse, delegate, serialise. An `if`
  about money or stock in a controller is in the wrong file.
- **Services never touch `req`/`res`.** They take typed inputs and return typed results,
  so `expireStaleReservations()` is callable from a cron job with no HTTP involved.
- **Transactions are owned by services.** `reserveStock` deliberately takes a transaction
  client and never opens its own — reserving stock is never the whole unit of work.
- **Everything throws typed errors.** One middleware maps `AppError` subclasses to HTTP
  with a stable machine-readable `code`. Clients branch on codes; messages are for humans.

Repositories were folded into services for this phase. With Prisma's typed client, a
repository layer that only forwards arguments is ceremony, not abstraction — it can be
introduced per-module if a service genuinely needs to swap data sources.

---

## 3. Tenant isolation — three independent layers

| Layer | Mechanism | Catches |
|---|---|---|
| 1 | Prisma client extension injects `tenantId` from AsyncLocalStorage | Ordinary ORM queries |
| 2 | Every composite unique/index leads with `tenantId` | Cross-tenant key collisions |
| 3 | Postgres RLS via `SET LOCAL app.tenant_id` | Raw SQL, jobs, anything that bypasses 1 |

`SET LOCAL` (not `SET`) is load-bearing: it is scoped to the transaction, so the value
cannot leak to the next request that borrows the same pooled connection.

The tenant id is validated against a UUID regex before interpolation, because `SET LOCAL`
cannot take a bind parameter. It always originates from a signed JWT, but the check makes
that guarantee local and auditable rather than something a reader must trace back four
layers.

---

## 4. Authentication

- **Access token** — JWT, 15 min, HS256, algorithm pinned on verify (without pinning,
  a forged `alg:"none"` token is accepted).
- **Refresh token** — opaque 256-bit random, stored as SHA-256, delivered in an
  `httpOnly` cookie. Never echoed in a response body.
- **Rotation with reuse detection** — every refresh issues a new token in the same
  `familyId`. Presenting an already-used token revokes the *entire family*. An attacker
  with a stolen token gets at most one cycle before the legitimate client's next refresh
  trips the detector.
- **`SameSite=Lax`, not `Strict`** — Strict drops the cookie on top-level navigation back
  from the payment gateway, silently logging the user out mid-checkout.
- **Uniform failure** — "no such user", "wrong password" and "no membership" all return
  the same 401. Distinguishing them turns login into a user-enumeration oracle.
- **Account lockout** after 5 failures complements rate limiting: the limiter caps
  requests per IP, lockout caps attempts per *account* across a distributed attack.

Permissions are recomputed from the role on every request rather than trusted from the
token body, so changing a role's permission set takes effect on deploy instead of waiting
for every issued token to expire.

---

## 5. The order transaction

One transaction, in this order:

1. Load tenant (seller state code) and customer (price tier, credit terms)
2. Resolve place of supply — **buyer GSTIN overrides the shipping address**, the statutory rule
3. Per line: resolve price → pick warehouse → compute tax
4. Sum, add shipping, round to the rupee with an explicit round-off line
5. Credit check if paying on account
6. Allocate a gapless order number
7. Create order + snapshot lines
8. Reserve stock (locked, ordered by id)
9. Append to the credit ledger
10. Audit

Partial success is worse than failure here — stock reserved with no order, or an order
with no reservation, is invisible until someone counts the godown.

### Why the invoice-number allocator is a locked counter

A Postgres `SEQUENCE` is non-transactional: a rolled-back transaction burns the number and
leaves a permanent hole. `MAX(n)+1` races and duplicates. GST law tolerates neither. So:
a counter row locked `FOR UPDATE` inside the caller's transaction. This serialises invoice
creation per tenant — the correct trade, since a hardware shop issues tens of invoices a
minute at most and correctness is a legal requirement.

### Why deadlock ordering matters

Stock rows are locked `ORDER BY id`. Two concurrent orders containing the same two SKUs in
opposite sequence would otherwise deadlock. Cement and TMT bars appear together in most
baskets, so this is not hypothetical.

---

## 6. Payments

Two independent confirmation paths, because neither is sufficient alone:

- **Client callback** — fast, gives immediate feedback, but the client can simply never
  call it (closed tab, dead battery, flaky network on a site).
- **Webhook** — authoritative and retried by Razorpay, but arrives seconds later.

Both funnel into one idempotent `settlePayment`. Whichever wins, the order is confirmed
exactly once.

The webhook route is mounted **before** `express.json()` with a raw body parser. HMAC
verification needs the exact bytes Razorpay signed; re-serialising parsed JSON changes key
order and whitespace, and the signature can never match. This is the single most common
reason webhook verification "mysteriously" fails.

Signature comparison uses `timingSafeEqual` — a plain `===` leaks the position of the first
differing byte through timing.

---

## 7. Built vs. remaining

**Built and verified:** auth, RBAC, catalogue, cart, orders (full lifecycle), inventory
ledger, pricing tiers, GST engine, invoicing, payments, audit, tenant isolation,
rate limiting, error handling, graceful shutdown.

**Not yet built — same patterns, no new architecture:**

| Module | Reuses |
|---|---|
| Suppliers, purchase orders, goods receipt | `addStock()` already exists and is tested |
| Returns & refunds | state machine + `addStock(RETURN_IN)` + refund rows |
| Delivery assignment & OTP | `generateOtp()` exists; `DeliveryTask` modelled |
| Stock transfers & adjustments | `addStock`/`deductStock` + the movement ledger |
| Addresses, wishlist, reviews, Q&A | plain CRUD over existing models |
| Reports (sales, GST, profit, ageing) | read-only aggregates; no new writes |
| Notifications (email/SMS/WhatsApp/push) | `NotificationService` + per-channel adapters |

I chose to build the **spine end to end and prove it** rather than half-build thirteen
modules. An order that reserves, invoices, dispatches and reconciles is worth more than
thirteen controllers that have never run.

---

## 8. Known gaps

1. **Address CRUD has no endpoint yet** — the verification run inserted one via SQL.
   Phase 4.
2. **Price sorting is approximated.** Sorting products by price needs a denormalised
   `minSellingPrice` on `Product`; currently `price_asc`/`price_desc` fall back to
   `createdAt` to keep the cursor stable.
3. **Split fulfilment is unsupported.** If no single warehouse can cover a line, the order
   is rejected rather than split. The error is `BAD_REQUEST`, which is less specific than
   `INSUFFICIENT_STOCK` — worth splitting into its own code.
4. **RLS policies are written in the doc but not yet applied** as a migration. Layers 1
   and 2 are active; layer 3 needs the hand-written migration from `04-database.md §3.4`.
5. **pgvector could not be exercised locally.** Homebrew ships pgvector only for PG 17/18
   and this machine runs PG 15, so the local migration swapped `vector(1536)` for `bytea`.
   No Phase 3 code path touches that column; it becomes real in Phase 6.
6. **No automated tests yet.** Verification was manual against a live database. Phase 7
   turns the checklist in §1 into Vitest + Supertest suites.

---

## 9. Running it

```bash
createdb hardware_erp_dev
npx prisma migrate dev --schema packages/db/prisma/schema.prisma
npx tsx packages/db/prisma/seed.ts

cd apps/api
cp .env.example .env       # set DATABASE_URL and a 32+ char JWT_ACCESS_SECRET
npm run dev
curl localhost:4000/health
```
