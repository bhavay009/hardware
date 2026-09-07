# Phase 7 — Testing

```
apps/api/tests/
  unit/          money · tax · state-machine · permissions · number-sequence
  integration/   order · http · procurement
  load/          autocannon smoke test
  helpers/       test database lifecycle + fixtures
apps/web/tests/  format · error mapping
.github/workflows/ci.yml
```

---

## 1. Result

```
147 tests passing — 136 API + 11 web, in ~9 seconds

  unit/money.test.ts            21   paise arithmetic, rounding, amount-in-words
  unit/tax.test.ts              20   CGST/SGST vs IGST, cess, zero-rated, odd-paisa split
  unit/state-machine.test.ts    19   every legal and illegal order transition
  unit/permissions.test.ts      11   role defaults, grants, denials
  unit/number-sequence.test.ts   6   financial-year boundaries in IST
  integration/order.test.ts     18   full lifecycle, credit, concurrency
  integration/http.test.ts      28   auth, RBAC, validation, tenant isolation, CORS
  integration/procurement.test.ts 13 PO approval chain, short supply, batches
  web/format.test.ts            11   money formatting, error mapping

Coverage (lib + shared + modules, AI excluded): 67% statements / 67% branches
Load smoke (rate limiting off): health 12,286 rps · catalogue 3,181 rps p99 13ms · 0 errors
```

---

## 2. Two production bugs the tests found

### The financial year was computed in the server's timezone

`financialYear()` used `date.getMonth()`, which reads **local** time. On a UTC
host — which is what Railway gives you — an invoice raised at 00:30 IST on 1 April
is 19:00 UTC on 31 March, so it would have been numbered into the **previous**
year's series.

That is a gap in one gapless sequence and a duplicate risk in the other, in a series
the tax authority requires to be unbroken. It is visible for roughly five and a half
hours a year, at the exact moment a shop is closing its books.

Now computed via `Intl.DateTimeFormat` in `Asia/Kolkata`. The test asserts the
boundary in **IST instants** rather than UTC ones, which is the rule the business
actually applies:

```ts
// 2026-03-31 23:59:59 IST  →  closing year
expect(financialYear(new Date("2026-03-31T18:29:59Z"))).toBe("2025-26");
// 2026-04-01 00:00:00 IST  →  new year
expect(financialYear(new Date("2026-03-31T18:30:00Z"))).toBe("2026-27");
```

Writing the test also surfaced that `order.service` carried its **own duplicate copy**
of the same logic — so the bug existed twice. Both now use the shared helper.

### `LOG_LEVEL=silent` was rejected by config validation

A narrow enum omitted `silent`, which pino supports. Minor, but it is the level any
test or batch job wants, and the failure mode was `process.exit(1)` during module
load — which inside a test runner reads as a silent crash rather than a config error.

---

## 3. What the tests actually assert

These are not smoke tests. The valuable ones:

**The ledger invariant, at every step of the lifecycle.**
```
PENDING    cached=1000  reserved=10  ledger=1000
CONFIRMED  cached=1000  reserved=10  ledger=1000
PACKED     cached=1000  reserved=10  ledger=1000
DISPATCHED cached= 990  reserved= 0  ledger= 990
```
Reservation never touches the physical count; dispatch releases and deducts in one
transaction; `SUM(stock_movements)` always equals `stock_items.quantity`.

**Overselling under real concurrency.** Ten simultaneous orders for 150 bags against
1000 in stock. At most six can succeed, and `reserved` must never exceed `quantity`.
Without row locking and the optimistic version guard all ten would read "1000
available" and reserve 1500.

**The odd-paisa GST split.** Across eight amounts, `CGST + SGST` must equal the
equivalent `IGST` exactly. Rounding each half independently makes them differ by a
paisa, and auditors notice.

**Invoice-number idempotency.** A repeated confirm is rejected *and* the invoice count
stays at 1 — a second call must not burn a number.

**Snapshot immutability.** Rename the product after the order exists; the line still
reports the original name, SKU and HSN.

**Tenant isolation, three ways.** Catalogue reads, cross-tenant order access, and the
admin dashboard count — each seeded with two real tenants.

**Login as a non-oracle.** Wrong password and unknown user return byte-identical
errors.

**Refresh rotation with theft detection.** Replaying a spent cookie returns
`TOKEN_REUSE_DETECTED`, and the still-valid cookie then dies too.

---

## 4. Test infrastructure decisions

**A separate `hardware_erp_test` database**, created and migrated on first run.
Sharing the dev database means a truncation wipes whatever you were looking at, which
is the fastest way to make people stop running tests.

**`TRUNCATE ... RESTART IDENTITY CASCADE` between tests**, not per-model deletes: one
statement, no foreign-key ordering, and resetting sequences is what lets a test assert
`INV/2026-27/00001` and still pass inside a suite.

**`fileParallelism: false`.** The integration suites share one database; running them
in parallel means two files truncating each other mid-test, which produces failures
that look random and cost hours.

**Fixtures seed stock through the ledger**, not with a bare row insert — so the
invariant holds from the first assertion rather than being violated by the fixture
itself. (That was a real bug in the Phase 5 seed, found the same way.)

### A fixture bug that looked like a security bug

Three tenant-isolation tests failed with a unique-constraint violation on
`User.email`. The instinct is to suspect the isolation code — but the constraint is
**correct by design**: a `User` is one global identity across every shop, and
`Membership` is what binds them to a tenant. Seeding two worlds needed distinct
emails. `Date.now()` was not enough either, since two seeds in the same millisecond
collide; a counter fixed it.

---

## 5. Load testing

Deliberately modest — a regression tripwire, not capacity planning. Real capacity
work needs production-shaped data on a machine that is not also running the database.

The first run reported ~96,000 non-2xx responses on the catalogue routes. That was the
**rate limiter working correctly**: 25 connections generate far more than the 300/min
budget. Two changes followed:

1. `DISABLE_RATE_LIMIT=true` — an explicit, loudly-warned env flag so a load run
   measures the application rather than the limiter.
2. The load script now names the likely cause when it sees non-2xx, instead of leaving
   it as a mystery.

```
health           12,286 rps   p50 1ms   p99  4ms   0 errors
catalogue list    3,181 rps   p50 7ms   p99 13ms   0 errors
categories        7,380 rps   p50 2ms   p99  7ms   0 errors
```

---

## 6. CI

`.github/workflows/ci.yml` — Postgres **with pgvector** as a service container, so CI
applies the real migration unmodified. Local runs still swap `vector(1536)` for
`bytea` because Homebrew only ships pgvector for PG 17/18 and this machine runs 15;
CI is where the schema is exercised exactly as production will see it.

Pipeline: install → generate → apply schema → typecheck → test API → test web →
build both.

---

## 7. Gaps

| Gap | Note |
|---|---|
| **No browser E2E** | Playwright would need a browser download and, more importantly, a human to confirm the rendering is right. Given I have never seen this UI, writing E2E assertions about it would be asserting my own assumptions |
| **No React component tests** | The web suite covers pure functions only. Component tests need jsdom + Testing Library |
| **AI module untested** | Excluded from coverage. Testing it needs either a live key or a recorded-fixture layer; the retrieval half was verified separately in Phase 6 |
| **67% coverage, not 90** | The uncovered third is mostly controllers reached only through HTTP tests, plus returns/delivery/reports code with no endpoints yet |
| **No mutation testing** | Would tell us whether these assertions are actually load-bearing |
| **Load test is single-node** | No connection-pool exhaustion or multi-instance rate-limit testing |

---

## 8. Running

```bash
npm test              # everything
npm run test:api      # API only
npm run test:coverage # with coverage report

# load (start the API with DISABLE_RATE_LIMIT=true first)
cd apps/api
LOAD_URL=http://localhost:4000 LOAD_TENANT_ID=<uuid> npm run test:load
```

The test database is created and migrated automatically on first run; `psql` must be
on PATH.
