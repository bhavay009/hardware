# Phase 1.4 — Database Design Notes

Schema: [`packages/db/prisma/schema.prisma`](../packages/db/prisma/schema.prisma)

**Verified:** `prisma validate` passes; `prisma migrate diff` generates
**70 tables, 37 enums, 155 indexes, 137 foreign keys** cleanly, including the
`vector(1536)` column.

---

## 1. The five decisions that shape everything else

### 1.1 Money is `Int` in paise

Floats cannot represent `0.1` exactly, and a 3–8% margin business cannot absorb
rounding drift across a million line items. `Int` in paise gives exact arithmetic up to
≈ ₹2.14 crore per field, which no single line item approaches. Lifetime aggregates
(`CustomerProfile.lifetimeValue`, `Supplier.totalPurchased`) use `BigInt` because they
genuinely can exceed it.

### 1.2 Quantity is `Decimal(18,3)`

Cement sells by the bag *and* the tonne; wire by the metre; sand by fractional truckloads.
Integer quantities would be wrong on day one. Three decimal places covers grams and
millimetres of a base unit.

### 1.3 Stock is a ledger, not a number

`StockMovement` is append-only and signed. `StockItem.quantity` is a **materialised cache**.
The invariant that must always hold:

```sql
SELECT "variantId", "warehouseId", SUM(quantity) FROM stock_movements
GROUP BY 1,2
-- must equal --
SELECT "variantId", "warehouseId", quantity FROM stock_items
```

**Verified in Phase 3** against a live database across the full order lifecycle
(reserve → confirm → pack → dispatch): the cached quantity and the ledger sum
agree at every step.

A nightly reconciliation job asserts this and alarms on drift. When (not if) a bug
corrupts the cache, it is rebuildable by replay. A bare counter would be unrecoverable.

### 1.4 Reserved ≠ sold

`StockItem` carries `quantity`, `reserved`, and `incoming` as separate columns.
`available = quantity - reserved` is computed at query time and never stored, so it can
never go stale. Overselling — the single most damaging bug in commerce — is prevented by
`StockItem.version`, an optimistic-concurrency counter asserted on every mutation.

### 1.5 Financial documents snapshot everything

`OrderItem` stores `productName`, `variantName`, `sku`, `hsnCode`, `unit`, `taxPercent`,
and `imageUrl` as **copies**, not joins. `Order.addressSnapshot` freezes both addresses as
JSON. Products get renamed, repriced, and deleted; a tax invoice is a legal document and
must render identically in five years.

---

## 2. Indexing strategy

Every index is justified by a query the application actually runs. Unjustified indexes
cost write throughput.

| Index | Serves |
|---|---|
| `products(tenantId, status, categoryId)` | Category listing — the hottest storefront read |
| `products(tenantId, isFeatured, status)` | Landing page rails |
| `product_variants(tenantId, sku)` UNIQUE | Barcode scan, SKU lookup, import de-dup |
| `product_variants(tenantId, sellingPrice)` | Price-range facet + sort |
| `stock_items(tenantId, variantId, warehouseId)` UNIQUE | The single most frequent write in the system |
| `stock_items(tenantId, quantity)` | Low-stock alert sweep |
| `stock_movements(tenantId, variantId, warehouseId, createdAt)` | Stock ledger replay & per-SKU history |
| `stock_movements(tenantId, referenceType, referenceId)` | "What did this order move?" |
| `orders(tenantId, status, createdAt)` | Admin order queue — the default admin screen |
| `orders(tenantId, membershipId, createdAt)` | Customer order history |
| `credit_ledger_entries(tenantId, customerProfileId, createdAt)` | Customer statement |
| `credit_ledger_entries(tenantId, dueDate)` | Receivables ageing report |
| `delivery_tasks(tenantId, deliveryPartnerMembershipId, status)` | Delivery PWA home screen |
| `audit_logs(tenantId, entityType, entityId)` | "Who changed this order?" |
| `search_query_logs(tenantId, resultCount)` | Zero-result mining — every zero result is a catalogue gap |

**Every composite index leads with `tenantId`.** Under a shared-schema model, an index that
doesn't lead with the tenant discriminator is close to useless — the planner must scan
across all tenants before filtering.

**Every unique constraint is scoped to the tenant.** A global `UNIQUE(sku)` would mean shop
B cannot use SKU `CEM-OPC-53` because shop A already did. This is the most common and most
embarrassing multi-tenant modelling bug.

---

## 3. What Prisma cannot express — manual migration required

Prisma's DSL doesn't cover these. They go into a hand-written migration applied after the
first `prisma migrate dev`, and are re-applied idempotently in CI.

### 3.1 pgvector HNSW index

```sql
CREATE INDEX IF NOT EXISTS product_embeddings_embedding_hnsw
  ON product_embeddings USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64);
```

### 3.2 Full-text search index

```sql
ALTER TABLE products ADD COLUMN IF NOT EXISTS search_vector tsvector
  GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', coalesce(name, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(array_to_string("searchKeywords", ' '), '')), 'B') ||
    setweight(to_tsvector('simple', coalesce("shortDescription", '')), 'C')
  ) STORED;

CREATE INDEX IF NOT EXISTS products_search_vector_gin
  ON products USING gin (search_vector);

-- Typo tolerance: "bathrom" -> "bathroom"
CREATE INDEX IF NOT EXISTS products_name_trgm
  ON products USING gin (name gin_trgm_ops);
```

### 3.3 JSONB facet index on variant attributes

```sql
CREATE INDEX IF NOT EXISTS product_variants_attributes_gin
  ON product_variants USING gin (attributes jsonb_path_ops);
```

### 3.4 Row-Level Security — the tenant isolation backstop

Applied to every tenant-scoped table. **Note the double quotes:** Prisma maps
*table* names to snake_case (`@@map`) but leaves *column* names camelCase, and
Postgres folds unquoted identifiers to lowercase — so `tenant_id` does not exist
and bare `tenantId` resolves to `tenantid` and fails.

```sql
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON orders
  USING ("tenantId" = current_setting('app.tenant_id', true)::uuid);
```

The API sets `SET LOCAL app.tenant_id = $1` at the start of every transaction, from
AsyncLocalStorage request context. This is the layer that holds when the Prisma extension
is bypassed by a raw query.

### 3.5 Partial indexes for soft deletes

Soft-deleted rows are dead weight in every hot index:

```sql
CREATE INDEX IF NOT EXISTS products_active
  ON products ("tenantId", "categoryId") WHERE "deletedAt" IS NULL;
```

### 3.6 Check constraints for invariants the type system can't hold

```sql
ALTER TABLE stock_items ADD CONSTRAINT stock_non_negative CHECK (quantity >= 0);
ALTER TABLE stock_items ADD CONSTRAINT reserved_within_quantity CHECK (reserved <= quantity);
ALTER TABLE reviews      ADD CONSTRAINT rating_range CHECK (rating BETWEEN 1 AND 5);
ALTER TABLE order_items  ADD CONSTRAINT positive_quantity CHECK (quantity > 0);
```

`reserved <= quantity` is enforced by the database rather than only by the service layer,
because it is the constraint that stops overselling and it must survive a code path we
forgot about.

---

## 4. Concurrency: how overselling is actually prevented

Three mechanisms, in order of operation, all inside one transaction:

1. `SELECT ... FOR UPDATE` on the `StockItem` rows being touched, ordered by `id` to
   prevent deadlock between concurrent orders touching overlapping baskets.
2. Optimistic `version` check — the update asserts the version read at the start.
3. The `reserved <= quantity` check constraint as the final backstop.

Reservations carry `Order.reservationExpiresAt`. A scheduled job releases expired
reservations for unpaid orders, writing a `RESERVATION_RELEASE` movement so the ledger
stays complete.

---

## 5. GST correctness

- Intra-state vs inter-state is decided by comparing `Tenant.stateCode` with
  `Address.stateCode` (place of supply). `Invoice.isInterState` freezes that decision.
- `cgst`/`sgst`/`igst`/`cess` are stored **separately at line level**, not derived at
  render time — GSTR-1 needs the split per HSN, per rate.
- Tax is computed per line, then summed. Computing on the order total and back-allocating
  produces rounding errors that fail reconciliation.
- `NumberSequence` gives gapless, per-tenant, per-financial-year invoice numbers via a
  row-locked counter incremented in the same transaction as the invoice.

---

## 6. Growth plan (when tables get large)

| Table | Growth driver | Plan |
|---|---|---|
| `stock_movements` | Every stock change | Monthly range partition on `createdAt` past ~50M rows |
| `audit_logs` | Every mutation | Monthly partition + archive to cold storage after 24 months |
| `search_query_logs` | Every search | Partition; aggregate into a rollup table, drop raw after 90 days |
| `delivery_location_pings` | GPS ping every 30s | Partition; retain 30 days |
| `notifications` | Every event | Retain 90 days |

Nothing here is built in Phase 1 — but the schema is shaped so partitioning is a migration,
not a rewrite.

---

## 7. Open questions for you

1. **Batch tracking** — should it be mandatory for every product, or opt-in per category?
   Mandatory gives exact per-batch margin; opt-in is far less friction at the counter.
   *Current schema supports both; default assumed opt-in.*
2. **Serial-number tracking** for high-value items (power tools, pumps) — needed in v1?
   Not currently modelled; it would add a `SerialNumber` table.
3. **Multi-branch as separate tenants or one tenant with multiple warehouses?**
   Currently modelled as one tenant, many warehouses. Separate tenants would mean separate
   catalogues and separate GSTINs — correct only if the branches are separate legal entities.
4. **E-invoicing (IRN/QR)** — required above ₹5 crore turnover. Fields exist but no
   integration is planned until you confirm the target customer size.
