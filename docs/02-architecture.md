# Phase 1.2 — System Architecture

## 1. Repository shape (pnpm workspaces + Turborepo)

```
hardware-erp/
├── apps/
│   ├── web/                    # Next.js 15 (App Router) — storefront + admin + all dashboards
│   └── api/                    # Express + TypeScript — REST API, the system of record
├── packages/
│   ├── db/                     # Prisma schema, migrations, seed, generated client
│   ├── contracts/              # Zod schemas + inferred TS types shared by api & web
│   ├── ui/                     # Shadcn-based design system (primitives + composed blocks)
│   ├── ai/                     # Claude clients, prompts, tool definitions, embedding pipeline
│   └── config/                 # eslint, tsconfig, tailwind preset
└── docs/
```

**Why a separate Express API rather than Next.js Route Handlers only.**
The ERP is consumed by more than the web app: the delivery-partner PWA, warehouse
barcode scanners, scheduled jobs (low-stock alerts, GST report generation), webhooks
(Razorpay), and eventually third-party integrations. A standalone API with its own
lifecycle, rate limits, and horizontal scaling is the right boundary. Next.js Server
Components call it server-to-server over the private network; the browser calls it
directly for mutations via TanStack Query.

---

## 2. Backend layering (strict, one direction of dependency)

```
HTTP  →  Route  →  Middleware  →  Controller  →  Service  →  Repository  →  Prisma
                   (authn/authz,   (I/O only:    (business    (data access
                    validation,     parse req,    rules,       only; no
                    rate limit,     call svc,     txns,        business
                    tenant ctx)     shape res)    events)      rules)
```

Rules that make this survive contact with a growing team:

- **Controllers contain no business logic.** They parse, delegate, and serialise. If a
  controller has an `if` about money or stock, it is in the wrong file.
- **Services never touch `req`/`res`.** They take typed DTOs and return typed results, so
  they are callable from a cron job or a queue worker unchanged.
- **Repositories never contain business rules.** They are the only place `prisma` is imported.
- **Transactions are owned by Services**, using `prisma.$transaction` with repositories
  accepting an optional transaction client.
- **Errors are typed** (`AppError` hierarchy: `NotFoundError`, `ConflictError`,
  `InsufficientStockError`, `CreditLimitExceededError`, …). One error middleware maps them
  to HTTP codes and a stable machine-readable `code` string. Stack traces never leave the server.

This is Clean Architecture applied with restraint: the layers earn their keep because
inventory and pricing logic genuinely needs to be reusable and unit-testable without HTTP.

---

## 3. Multi-tenancy: shared schema + `tenantId` + Row-Level Security

Three options were considered:

| Approach | Verdict |
|---|---|
| Database per tenant | Rejected — thousands of shops means thousands of connection pools and migrations. Operationally fatal at our target scale. |
| Schema per tenant | Rejected — Prisma has poor multi-schema ergonomics; migrations become O(tenants). |
| **Shared schema + `tenantId` + RLS** | **Chosen.** One migration, one pool, linear scaling. |

The risk of the chosen approach is exactly one thing: **a forgotten `WHERE tenantId = ?`
leaks another shop's data.** We defend in three independent layers:

1. **Prisma Client Extension** — a query extension injects `tenantId` into every `where`,
   `create`, and `update` for tenant-scoped models, sourced from AsyncLocalStorage request context.
2. **Postgres RLS** — every tenant-scoped table has `ENABLE ROW LEVEL SECURITY` with a
   policy on `current_setting('app.tenant_id')`, set via `SET LOCAL` at the start of each
   transaction. Even a raw SQL query with a bug cannot cross tenants.
3. **Composite unique constraints and indexes are always `(tenantId, …)`** — never a bare
   global unique on `sku` or `email`, which would collide across shops.

Defence in depth, because one of these will eventually be bypassed.

---

## 4. Authentication & authorisation

- **Access token**: JWT, 15-minute TTL, `HS256` (single issuer), carries
  `{ sub, tenantId, membershipId, role, permissions[] }`. Never stored in localStorage.
- **Refresh token**: opaque 256-bit random, **stored hashed (SHA-256) in the DB**, 30-day
  TTL, delivered as `httpOnly; Secure; SameSite=Lax` cookie.
- **Rotation with reuse detection**: every refresh issues a new token and marks the old one
  used, linking them in a family. Presenting an already-used token revokes the *entire
  family* and forces re-login — the standard mitigation for token theft.
- **RBAC**: roles are coarse (`SUPER_ADMIN`, `ADMIN`, `SALES_MANAGER`, `WAREHOUSE_STAFF`,
  `DELIVERY_PARTNER`, `CUSTOMER`); permissions are fine (`order:cancel`, `product:write`,
  `report:profit:read`). Roles map to permission sets, and a membership may carry extra
  grants/denials. Middleware asserts permissions, not roles — so a shop can create a
  "Senior Cashier" without a code change.
- A `User` is global (one identity, one email/phone). A `Membership` binds a user to a
  tenant with a role. This is what lets one contractor buy from many shops on the platform,
  and one shop owner run two branches.

---

## 5. Search architecture

Search quality is a competitive feature, so it gets a real design and a swappable interface
(`SearchProvider`).

**v1 — Postgres only, no extra infrastructure:**
- `pg_trgm` for typo tolerance and fuzzy prefix matching (`bathrom` → `bathroom`)
- `tsvector` GIN index over name + brand + category + synonyms for lexical relevance
- **`pgvector`** (`vector(1536)`) HNSW index over product embeddings for semantic recall —
  this is what makes "bathroom pipe" surface CPVC elbows
- A `SearchSynonym` table (tenant-scoped, seeded with a domain dictionary:
  `nal → tap → faucet`, `sariya → TMT → rebar`, `bijli → electrical`) expanded at query time
- Results from lexical and vector search are fused with Reciprocal Rank Fusion

**v2 — swap in Typesense/Meilisearch** behind the same interface if p95 latency degrades.
We do not pay that operational cost until measurements demand it.

---

## 6. Performance & rendering strategy

| Surface | Strategy | Reason |
|---|---|---|
| Landing page | Static (ISR, revalidate 1h) | Pure marketing, must be instant, SEO-critical |
| Category / product pages | Server Components + ISR, tag-based revalidation on product update | SEO + shareability; stock/price hydrated client-side so cached HTML is never stale on price |
| Cart / checkout | Client Components + TanStack Query | Fully personal, no cache value |
| Admin dashboard | Client-side, TanStack Query with `staleTime` tuned per widget | Interactive, auth-gated, no SEO |
| Reports | Server-generated, streamed, paginated + cursor-based | Datasets grow unbounded |

Caching: Redis for sessions/rate-limits/hot catalogue reads, with **cache keys always
prefixed by `tenantId`**. Cursor pagination everywhere a list can exceed a few hundred rows
(offset pagination degrades badly and breaks under concurrent writes).

---

## 7. Security baseline (non-negotiable, wired in Phase 3)

`helmet` · strict CORS allowlist · `express-rate-limit` backed by Redis (tighter buckets on
auth and AI endpoints) · Zod validation on **every** input incl. params and query · output
sanitisation for anything rendered as HTML · `argon2id` password hashing · signed Razorpay
webhook verification · append-only `AuditLog` for every state change to money, stock, or
permissions · secrets from env only, never committed · Cloudinary uploads via **signed
server-generated** upload params so the browser never holds an API secret.

---

## 8. Data integrity rules the schema enforces

- **Stock is a ledger, not a number.** `StockItem.quantity` is a materialised cache;
  `StockMovement` is the append-only truth. Any discrepancy is recoverable by replay.
- **Reserved vs available stock** are separate columns — an item in a pending order is
  reserved, not sold, and must not be double-promised.
- **Order lines snapshot price, tax rate, and product name at time of order.** Products
  change; invoices are legal documents and must never retroactively mutate.
- **Invoice numbers are per-tenant, per-financial-year, gapless sequences** generated inside
  the same transaction as the invoice, using a row-locked counter. GST law does not
  tolerate gaps.
- **Deletes are soft** (`deletedAt`) for anything referenced by a financial document.
