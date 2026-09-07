# Phase 5 — Admin Dashboard & ERP Modules

Backend: [`apps/api/src/modules/analytics`](../apps/api/src/modules/analytics),
[`apps/api/src/modules/procurement`](../apps/api/src/modules/procurement)
Frontend: [`apps/web/src/app/admin`](../apps/web/src/app/admin),
[`apps/web/src/components/admin`](../apps/web/src/components/admin)

---

## 1. Verified against the live database

```
✓ tsc --noEmit (api + web)     0 errors
✓ next build                   16 routes
✓ all 6 admin routes serve     /admin · orders · inventory · purchase-orders · customers · reports

Dashboard
✓ revenue / orders / AOV       today vs yesterday deltas
✓ gross profit ₹450            = (39500 − 35000) paise × 10 — real per-batch margin
✓ revenue series               30 points, gap-filled by generate_series
✓ sales by category            Cement ₹4,661
✓ top products                 CEM-UT-PPC-50
✓ order pipeline               grouped by status

Procurement (the previously untested inbound path)
✓ supplier created             SUP-0002
✓ purchase order               PO/2026-27/00001 — 200 × ₹350 = ₹70,000 + 18% = ₹82,600
✓ PO state machine             DRAFT → PENDING_APPROVAL → APPROVED → SENT_TO_SUPPLIER
✓ illegal transition rejected  SENT_TO_SUPPLIER → DRAFT = INVALID_STATE_TRANSITION
✓ short supply handled         180 received of 200, 5 rejected → discrepancy flagged
✓ only accepted stock moved    990 → 1165 (+175, NOT +180)
✓ batch created                BATCH-JUL-01, remaining 175, cost ₹350
✓ PO reconciled                PARTIALLY_RECEIVED, received 180 of 200
✓ LEDGER INVARIANT             1165 cached == 1165 ledger sum

Reports
✓ GST                          HSN 25232930 @ 18% — taxable ₹3,950, CGST ₹355.50, SGST ₹355.50
✓ inventory valuation          ₹4,07,750 across 1 SKU
✓ receivables ageing           buckets from the credit ledger

RBAC
✓ WAREHOUSE_STAFF → /admin/reports/gst   403
✓ WAREHOUSE_STAFF → /admin/inventory     200  (correctly holds stock:read)
```

### Two real bugs this run caught

**1. `res.json()` cannot serialize BigInt — and the fix had to be global.**
Creating a supplier returned `500 "Do not know how to serialize a BigInt"`, because
`Supplier.totalPurchased` is a BigInt column. I had already worked around this at one
call site (`Number(c.lifetimeValue)` in the customer list) — which is precisely the
kind of local patch that gets forgotten by the next model with a BigInt field. It is
now handled once at boot in [`lib/json.ts`](../apps/api/src/lib/json.ts): a
`BigInt.prototype.toJSON` that returns a Number inside the safe-integer range and a
String outside it, so a value can never silently lose precision.

Worth noting the failure mode: the supplier **was written to the database** and only
the response serialisation failed, leaving an orphan row (visible as the duplicate
SUP-0001 in testing). A 500 after a successful commit is a genuinely nasty class of
bug, and it argues for exactly this kind of global fix rather than per-endpoint care.

**2. `/admin/customers` had no query validation — I broke my own rule.**
The handler read `cursorPaginationSchema`-shaped params, but I never attached
`validate({ query })` to the route. With no validation the `limit` default never
applied, `take` reached Prisma as `undefined`, and the endpoint threw a
`PrismaClientValidationError`. This is the exact failure the "validate every input,
including query and params" rule exists to prevent, and the rule caught nothing
because I skipped it. The route now validates.

---

## 2. Charts: the method, not the taste

I ran the palette through a validator rather than eyeballing it.

**Most of these charts encode magnitude, not identity**, so they use a **single hue**.
Painting each category a different colour would imply the categories are a
palette-worthy dimension; painting them darker-where-bigger would imply an ordering
that bar length already carries. Both are noise. This also sidesteps the categorical
palette entirely for the common case.

Where a categorical set *is* needed, the three slots are validated in both modes:

```
LIGHT (all-pairs): lightness PASS · chroma PASS · CVD ΔE 9.2 PASS
                   normal-vision ΔE 24.0 PASS · contrast WARN (slot 3 at 2.74)
DARK  (all-pairs): lightness PASS · chroma PASS · CVD ΔE 9.4 PASS
                   normal-vision ΔE 20.9 PASS · contrast PASS
```

The light-mode contrast WARN is **not dismissable** — it obligates relief. So every
chart ships **visible direct labels** and a **table view toggle**; no value is ever
readable only by hovering.

Other rules followed, each because it is a known failure mode:

| Rule | Why |
|---|---|
| **No dual axis, anywhere** | Revenue and order count are different scales, so they are separate views — a second y-axis is the single worst thing you can do to a chart |
| Bars capped at 10px with a 4px rounded data-end | Thick saturated blocks read loud |
| Gridlines hairline, solid, recessive | Dashed gridlines add noise and read as a data series |
| Selective direct labels | A number on every point is chaos and goes unread |
| Hero figures in the sans face, **proportional** numerals | Tabular figures make a large standalone number look gappy; they belong in columns |
| Table cells `tabular-nums`, right-aligned | The opposite case — digits must line up in a column |
| Filters in one row above the charts | Per-chart filters fragment the mental model |
| Dim on refetch, no skeleton flash | A skeleton on every range change reads as the page breaking |
| Dark mode re-stepped, not flipped | An inverted palette goes muddy |

---

## 3. Design decisions in the ERP surface

**Revenue excludes cancelled orders, everywhere.** `REVENUE_STATUSES` is
`CONFIRMED → DELIVERED`. Including cancelled orders inflates every number on the page
and is the most common reporting bug in a commerce back office.

**Gross profit uses `costPriceAtSale`**, written at dispatch from the batch actually
consumed — real per-batch margin, not an average that hides which cement purchase made
money. Lines not yet dispatched have a null cost and are **excluded**; counting them at
zero cost would report 100% margin.

**Time series are gap-filled with `generate_series`.** Without it a quiet day vanishes
and the chart silently compresses a three-day gap into one segment, misreporting the trend.

**Low stock is per-variant against its own threshold.** A shop keeps 500 bags of cement
and 5 impact drills; one global number would either scream about the drills or stay
silent about the cement.

**Every aggregate is SQL, never fetch-then-reduce-in-JS.** Not premature optimisation:
two years of history is hundreds of thousands of order lines, and "load all orders and
sum them" is the query that takes the dashboard from 80ms to thirty seconds around
month eighteen.

**Stock adjustment takes a signed *difference*, not a new absolute quantity.** "Add 5"
and "set to 5" are different intents, and one ambiguous field is how a cycle count wipes
a godown. It also routes through the same `addStock()` the goods receipt uses, so there
is exactly one code path that can move stock and it always writes a ledger row.

**Short supply is recorded, not rejected.** The supplier sends 180 bags against a PO for
200 because that is what fit on the truck. Refusing the receipt would just mean the stock
never gets counted. We record what arrived, flag the discrepancy, move only the *accepted*
quantity (received minus rejected), and leave the PO `PARTIALLY_RECEIVED`.

**Action columns offer only the next legal transition**, read from the same state table
the service enforces. Showing every button and letting the server reject most of them
trains people to ignore errors.

**Customers are sorted by outstanding balance.** The list a shop owner actually wants is
"who owes me money", not "who signed up most recently".

---

## 4. Not built

| Item | Status |
|---|---|
| PO / GRN **creation forms** in the UI | API works and is tested by curl; the admin screens list and transition but do not yet compose a new PO |
| Product create/edit screens | API endpoint exists (`POST /catalog/products`); no admin form |
| Returns, delivery assignment, stock transfers | Modelled, service helpers exist, no endpoints or UI |
| Expenses | Modelled only |
| Super-admin / SaaS surface | Plans, subscriptions and feature flags are modelled; no `/platform` app |
| Store themes, custom domains | `TenantSettings` and `TenantDomain` modelled; the token architecture supports runtime theming, but the resolver is still the `NEXT_PUBLIC_TENANT_ID` env var |
| Notifications | `NotificationService` not implemented |
| PDF invoices | `Invoice.pdfUrl` is null; the UI says "PDF generating" rather than showing a dead link |
| Shared `packages/contracts` | Types are still hand-written on both sides — the duplication is now genuinely costly and should be the first thing done in Phase 6 |

**Still not visually verified.** No browser tool here. Routes were fetched and asserted
on content, everything type-checks and builds, but the dashboard layout, chart geometry
and label collisions have not been *seen*. The dataviz method explicitly ends with
"render it and look at it" — that step is outstanding and is yours.

---

## 5. Running it

```bash
cd apps/api && npm run dev     # :4000
cd apps/web && npm run dev     # :3000  →  /admin
```

Sign in as a user whose membership role is `ADMIN`. The seed creates a `CUSTOMER`;
promote it with:

```sql
UPDATE memberships SET role = 'ADMIN' WHERE "tenantId" = '<tenant-id>';
```
