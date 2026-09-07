# Hardware & Construction Material ERP + Commerce Platform

A multi-tenant SaaS that gives an Indian hardware shop **both** a real ERP (inventory,
procurement, GST invoicing, credit ledger, delivery) **and** its own branded B2B storefront,
with AI that understands construction materials.

---

## Phase status

| Phase | Scope | Status |
|---|---|---|
| 1 | Research · Architecture · User flows · Database | ✅ Approved |
| 2 | UI design system · landing page | ✅ Approved |
| 3 | Backend — API, services, auth, payments | ✅ Approved |
| 4 | Frontend — storefront, cart, checkout, account | ✅ Approved |
| 5 | Admin dashboard + ERP modules | ✅ Approved |
| 6 | AI — semantic search, voice, image, BOQ quotes, chatbot | ✅ Approved |
| 7 | Testing — unit, integration, load, CI | ✅ Approved |
| **8** | Deployment — Vercel, Railway, CI/CD, observability | ✅ **Complete — awaiting approval** |

---

## Phase 1 deliverables

| Document | Contents |
|---|---|
| [`docs/01-research.md`](docs/01-research.md) | Domain research, competitive positioning, how each AI feature actually works, stated assumptions, explicit non-goals |
| [`docs/02-architecture.md`](docs/02-architecture.md) | Monorepo shape, backend layering, multi-tenancy + RLS, auth with refresh-token rotation, search architecture, rendering strategy, security baseline |
| [`docs/03-user-flows.md`](docs/03-user-flows.md) | All six roles, order state machine, warehouse/delivery/BOQ flows, notification matrix |
| [`docs/04-database.md`](docs/04-database.md) | Design rationale, indexing strategy, RLS/pgvector/FTS migrations Prisma can't express, concurrency, GST correctness, growth plan |
| [`packages/db/prisma/schema.prisma`](packages/db/prisma/schema.prisma) | The complete data model — 70 tables, 37 enums, 155 indexes |

**Verification:** `prisma validate` passes and `prisma migrate diff` generates clean DDL.

```bash
cd packages/db
DATABASE_URL="postgresql://u:p@localhost:5432/db" npx prisma validate
```

---

## Phase 2 deliverables

| Item | Contents |
|---|---|
| [`docs/05-design-system.md`](docs/05-design-system.md) | Design thesis, OKLCH two-layer colour architecture, type system, motion vocabulary, accessibility |
| [`apps/web/src/app/globals.css`](apps/web/src/app/globals.css) | Design tokens — palette, semantic layer, light/dark, easings, utilities |
| [`apps/web/src/components/ui`](apps/web/src/components/ui) | Button, Card, Badge, Input, Textarea, Accordion, Eyebrow, ThemeToggle |
| [`apps/web/src/components/motion`](apps/web/src/components/motion) | Reveal, Stagger, Parallax, TextReveal, CountUp, ScrollProgress |
| [`apps/web/src/components/landing`](apps/web/src/components/landing) | All ten landing sections + nav + footer |

**Verification:** `next build` compiles with 0 type errors, route `/` prerenders as static
content at 176 kB First Load JS, and all section copy is present in the server-rendered HTML.

---

## Phase 3 deliverables

| Item | Contents |
|---|---|
| [`docs/06-backend.md`](docs/06-backend.md) | Verification log, layering, tenant isolation, auth design, order transaction, payments, gaps |
| [`apps/api/src/lib`](apps/api/src/lib) | Tenant-scoped Prisma client, typed errors, request context, tokens, argon2id, money |
| [`apps/api/src/middleware`](apps/api/src/middleware/index.ts) | authn, authz, Zod validation, Redis rate limits, error handler |
| [`apps/api/src/modules`](apps/api/src/modules) | auth · catalog · cart · order · inventory · pricing · invoice · payment |
| [`apps/api/src/routes.ts`](apps/api/src/routes.ts) | Whole auth/authz surface on one screen |
| [`packages/db/prisma/seed.ts`](packages/db/prisma/seed.ts) | Idempotent dev seed |

**Verified against a live PostgreSQL database**, not just typechecked: full order
lifecycle (`PENDING → CONFIRMED → PACKED → DISPATCHED`), CGST/SGST split, gapless
invoice numbering, stock reservation vs deduction, and the ledger invariant
`SUM(stock_movements) == stock_items.quantity` holding at every step.

---

## Phase 4 deliverables

| Item | Contents |
|---|---|
| [`docs/07-frontend.md`](docs/07-frontend.md) | Verification log, rendering strategy, token model, data layer, UI decisions, gaps |
| [`apps/web/src/lib/api-client.ts`](apps/web/src/lib/api-client.ts) | Typed client, deduplicated silent refresh, server fetch with ISR tags |
| [`apps/web/src/stores`](apps/web/src/stores) | Zustand: memory-only access token, ephemeral UI state |
| [`apps/web/src/hooks/index.ts`](apps/web/src/hooks/index.ts) | TanStack Query hooks — catalogue, cart, orders, auth |
| [`apps/web/src/components/storefront`](apps/web/src/components/storefront) | Header, product card/grid, filters, quantity stepper, cart drawer |
| [`apps/web/src/app/(storefront)`](apps/web/src/app) | Products, product detail (SSR), cart, checkout, order tracking |
| [`apps/api/src/modules/customer`](apps/api/src/modules/customer) | Address CRUD (the Phase 3 gap, now closed) |

**Verified against the live API:** product detail server-renders real catalogue data;
login sets an httpOnly cookie and never returns the refresh token in the body; a rotated
cookie replay is rejected with `TOKEN_REUSE_DETECTED` and revokes the whole family.

### Running the whole stack

```bash
createdb hardware_erp_dev
npx prisma migrate dev --schema packages/db/prisma/schema.prisma
npx tsx packages/db/prisma/seed.ts          # prints the tenant id

cd apps/api && cp .env.example .env && npm run dev    # :4000
cd apps/web && npm run dev                            # :3000
```

`apps/web/.env.local` needs `NEXT_PUBLIC_API_URL` and the seeded `NEXT_PUBLIC_TENANT_ID`.

---

## Phase 5 deliverables

| Item | Contents |
|---|---|
| [`docs/08-admin.md`](docs/08-admin.md) | Verification log, chart method + palette validation, ERP design decisions, gaps |
| [`apps/api/src/modules/analytics`](apps/api/src/modules/analytics) | Dashboard aggregates, GST / inventory / receivables reports, admin controller |
| [`apps/api/src/modules/procurement`](apps/api/src/modules/procurement) | Suppliers, purchase orders, goods receipt (the inbound stock ledger) |
| [`apps/api/src/lib/json.ts`](apps/api/src/lib/json.ts) | Global BigInt JSON serialisation |
| [`apps/web/src/components/admin/charts.tsx`](apps/web/src/components/admin/charts.tsx) | Stat tiles, revenue chart, ranked bars, status breakdown — all with table views |
| [`apps/web/src/app/admin`](apps/web/src/app/admin) | Dashboard · Orders · Inventory · Purchasing · Customers · Reports |

**Verified against the live database:** full procurement cycle (supplier → PO → state
machine → goods receipt with short supply), stock moving 990 → 1165 with only the
*accepted* quantity, the ledger invariant holding, GST report HSN-wise, and RBAC
returning 403 for a warehouse role on reports.

Chart palette validated in both modes with the dataviz validator (all six checks);
the light-mode contrast warning is relieved by direct labels plus a table view on
every chart.

---

## Phase 6 deliverables

| Item | Contents |
|---|---|
| [`docs/09-ai.md`](docs/09-ai.md) | Verification log, retrieval architecture, model choices, what is and isn't verified |
| [`apps/api/src/modules/ai/retrieval.service.ts`](apps/api/src/modules/ai/retrieval.service.ts) | Hybrid search — lexical + trigram + pgvector, fused with RRF |
| [`apps/api/src/modules/ai/search.service.ts`](apps/api/src/modules/ai/search.service.ts) | Query understanding + Claude re-ranking over a real shortlist |
| [`apps/api/src/modules/ai/agent.service.ts`](apps/api/src/modules/ai/agent.service.ts) | Voice/chat ordering agent (tool use) and catalogue chatbot |
| [`apps/api/src/modules/ai/document.service.ts`](apps/api/src/modules/ai/document.service.ts) | BOQ extract → match → draft quotation; image search |
| [`apps/web/src/components/ai`](apps/web/src/components/ai) | Assistant (text/voice/photo) + chat widget |
| [`apps/web/src/app/admin/quotations`](apps/web/src/app/admin/quotations) | BOQ upload and confidence-flagged review |

**Verified without an API key:** hybrid retrieval passes 9/9 cases against the live
database — including misspellings ("cemant", "ultratesh"), Hindi slang via synonyms
("bori"), and a clean miss for something not stocked. Every AI route degrades to a
clean `400 AI_NOT_CONFIGURED` rather than a 500 when unconfigured.

**Not verified:** no live Claude call was made — there is no API key in this
environment. Prompt quality is exactly what a compiler cannot check.

---

## Phase 7 deliverables

| Item | Contents |
|---|---|
| [`docs/10-testing.md`](docs/10-testing.md) | Result, the two production bugs found, infrastructure decisions, gaps |
| [`apps/api/tests/unit`](apps/api/tests/unit) | Money, GST, order state machine, permissions, financial year |
| [`apps/api/tests/integration`](apps/api/tests/integration) | Order lifecycle, HTTP/auth/RBAC/tenant isolation, procurement |
| [`apps/api/tests/load`](apps/api/tests/load) | autocannon smoke test with thresholds |
| [`.github/workflows/ci.yml`](.github/workflows/ci.yml) | Postgres+pgvector service, typecheck → test → build |

```
147 tests passing (136 API + 11 web) in ~9s · 67% coverage
Load: health 12,286 rps · catalogue 3,181 rps p99 13ms · 0 errors
```

**Two production bugs found:** the financial year was computed in the *server's*
timezone (a UTC host would number a 1-April-IST invoice into the previous year's
gapless series — and `order.service` carried a duplicate copy of the same logic), and
`LOG_LEVEL=silent` was rejected by config validation.

```bash
npm test              # everything
npm run test:coverage # with coverage
```

---

## Phase 8 deliverables

| Item | Contents |
|---|---|
| [`docs/11-deployment.md`](docs/11-deployment.md) | Topology, full env var reference, first deploy, rollback, observability, honest verification gaps |
| [`apps/api/Dockerfile`](apps/api/Dockerfile) | Multi-stage node:22-slim, `--ignore-scripts`, dev deps pruned, non-root, tini, HEALTHCHECK |
| [`railway.toml`](railway.toml) | Migrate-on-start, `/ready` healthcheck, bounded restart policy |
| [`apps/web/vercel.json`](apps/web/vercel.json) | bom1 region, HSTS + frame/sniff/referrer headers, `Permissions-Policy` allowing camera + mic for voice and image search |
| [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) | Deploys the exact SHA CI passed on, external readiness verification, partial-deploy detection |
| [`packages/db/prisma/manual/row-level-security.sql`](packages/db/prisma/manual/row-level-security.sql) | RLS policies — **opt-in and not auto-applied**, with the prerequisite spelled out |

**Verified against a live process:** `/health` stays 200 while `/ready` correctly drops
to `503 database unreachable` when the database is dropped out from under a running
API — so a Postgres blip pulls an instance from the load balancer instead of killing
every healthy container. Booting against a missing database fails fast with `P1003`.
The scheduler registers all four jobs and SIGTERM shuts down cleanly.

**One deployment bug found:** the start command ran `npx prisma migrate deploy`, but
`prisma` was a dev dependency and the image runs `npm prune --omit=dev`. It happened to
survive only because `@prisma/client` lists it as a peer dependency — and `npx` would
have silently *downloaded* it otherwise, turning a missing dependency into a slow,
network-dependent boot. Now an explicit production dependency, invoked by path.

**Not verified:** no Docker daemon, so the image was never built; no GitHub remote, so
the deploy workflow never ran. Both are listed with everything else in
[`docs/11-deployment.md` § 8](docs/11-deployment.md).

---

## Tech stack

**Frontend** — React · Next.js 15 (App Router) · TypeScript · Tailwind · Framer Motion ·
Shadcn UI · React Hook Form · TanStack Query · Zustand
**Backend** — Node.js · Express · PostgreSQL 15 · Prisma
**Auth** — JWT access tokens + rotating refresh tokens with reuse detection · RBAC
**AI** — Claude (`claude-opus-5`) for extraction, re-ranking, and tool-use agents · pgvector
**Storage / Payments** — Cloudinary · Razorpay
**Deploy** — Vercel (web) · Railway (api + Postgres + Redis)

---

## Domain model at a glance

```
Platform     Plan · Tenant · Subscription · TenantSettings · TenantDomain · FeatureFlag
Identity     User · Membership · RefreshToken · VerificationToken · DeviceToken
Customers    CustomerProfile · Address · CreditLedgerEntry
Catalogue    Category · Brand · Product · ProductVariant · ProductImage ·
             ProductSpecification · ProductRelation · ProductEmbedding · TaxRate
Pricing      PriceTier · PriceTierEntry
Inventory    Warehouse · StockItem · StockBatch · StockMovement ·
             StockTransfer · StockAdjustment
Procurement  Supplier · PurchaseOrder · GoodsReceipt · SupplierInvoice
Commerce     Cart · Wishlist · Order · OrderItem · OrderStatusHistory
Finance      NumberSequence · Invoice · Payment · Refund · Expense
Fulfilment   Shipment · DeliveryTask · DeliveryLocationPing · ReturnRequest
Quotations   DocumentUpload · Quotation · QuotationItem
Search       SearchSynonym · SearchQueryLog
AI           AiInteraction · AiMessage
Social       Review · ProductQuestion · ProductAnswer
Ops          Notification · NotificationTemplate · AuditLog
```

---

## Architectural rules that are not negotiable

1. **The ERP is the system of record; the storefront is a channel into it.** One source of
   truth for stock, always.
2. **Stock is an append-only ledger.** `StockItem` is a rebuildable cache of `StockMovement`.
3. **Money is integer paise.** Never a float.
4. **Financial documents snapshot their data.** Invoices never mutate retroactively.
5. **AI proposes; humans dispose.** No AI feature writes business state directly — it
   produces a draft cart or draft quotation that a person confirms.
6. **Tenant isolation is defended in depth:** a Prisma client extension, `tenantId`-leading
   composite keys, and Postgres RLS. The first two are active and covered by tests with two
   real tenants; RLS ships written but **not enabled** — see
   [`docs/11-deployment.md` § 7](docs/11-deployment.md).
