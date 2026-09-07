-- ============================================================================
--  Hardening: constraints, indexes and search infrastructure Prisma cannot express
--
--  Everything here was specified in docs/04-database.md and has been running as
--  documentation rather than as code since Phase 1. This migration makes it real.
--
--  Note on identifier quoting: Prisma maps *table* names to snake_case via
--  @@map but leaves *column* names camelCase, and Postgres folds unquoted
--  identifiers to lowercase. Every column reference below is therefore quoted.
-- ============================================================================

-- ── Check constraints ───────────────────────────────────────────────────────
-- The service layer enforces these too. They exist here because they are the
-- constraints that stop overselling and corrupt money, and they must survive a
-- code path nobody remembered to guard.

ALTER TABLE "stock_items"
  ADD CONSTRAINT "stock_quantity_non_negative" CHECK (quantity >= 0);

-- The single most important constraint in the schema: reserved stock can never
-- exceed what physically exists.
ALTER TABLE "stock_items"
  ADD CONSTRAINT "stock_reserved_within_quantity" CHECK (reserved >= 0 AND reserved <= quantity);

ALTER TABLE "order_items"
  ADD CONSTRAINT "order_item_positive_quantity" CHECK (quantity > 0);

ALTER TABLE "order_items"
  ADD CONSTRAINT "order_item_non_negative_money" CHECK (
    "unitPrice" >= 0 AND "taxAmount" >= 0 AND "totalAmount" >= 0
  );

ALTER TABLE "orders"
  ADD CONSTRAINT "order_paid_not_negative" CHECK ("paidAmount" >= 0);

ALTER TABLE "reviews"
  ADD CONSTRAINT "review_rating_range" CHECK (rating BETWEEN 1 AND 5);

ALTER TABLE "product_variants"
  ADD CONSTRAINT "variant_price_non_negative" CHECK (
    "sellingPrice" >= 0 AND mrp >= 0 AND "costPrice" >= 0
  );

ALTER TABLE "customer_profiles"
  ADD CONSTRAINT "credit_limit_non_negative" CHECK ("creditLimit" >= 0);

ALTER TABLE "stock_batches"
  ADD CONSTRAINT "batch_remaining_within_quantity" CHECK (remaining >= 0 AND remaining <= quantity);

-- Gapless document sequences must only ever move forward.
ALTER TABLE "number_sequences"
  ADD CONSTRAINT "sequence_value_non_negative" CHECK ("currentValue" >= 0);


-- ── Full-text search ────────────────────────────────────────────────────────
-- A generated column so the vector can never drift from the row it describes.
-- 'simple' rather than 'english': the catalogue is full of trade nouns and part
-- numbers where stemming does more harm than good ("cementing" is not a word a
-- hardware shop needs conflated with "cement").

-- `array_to_string` is STABLE, not IMMUTABLE, so Postgres refuses it inside a
-- generated column ("generation expression is not immutable"). It is in fact
-- deterministic for a text[] input, so we wrap it in an IMMUTABLE function.
-- Marking a function immutable is a promise to the planner — safe here because
-- text[] → text has no dependency on collation, timezone or search_path.
CREATE OR REPLACE FUNCTION immutable_array_to_string(arr text[], sep text)
  RETURNS text
  LANGUAGE sql
  IMMUTABLE
  PARALLEL SAFE
  RETURNS NULL ON NULL INPUT
AS $$ SELECT array_to_string(arr, sep) $$;

ALTER TABLE "products"
  ADD COLUMN IF NOT EXISTS "searchVector" tsvector
  GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', coalesce(name, '')), 'A') ||
    setweight(to_tsvector('simple', coalesce(immutable_array_to_string("searchKeywords", ' '), '')), 'B') ||
    setweight(to_tsvector('simple', coalesce("shortDescription", '')), 'C')
  ) STORED;

CREATE INDEX IF NOT EXISTS "products_search_vector_gin"
  ON "products" USING gin ("searchVector");


-- ── Trigram indexes (typo tolerance) ────────────────────────────────────────
-- gin_trgm_ops supports both the `%` similarity operator and `<%`
-- word_similarity, which is the one the retrieval layer actually uses.

CREATE INDEX IF NOT EXISTS "products_name_trgm"
  ON "products" USING gin (name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "product_variants_sku_trgm"
  ON "product_variants" USING gin (sku gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "brands_name_trgm"
  ON "brands" USING gin (name gin_trgm_ops);


-- ── Variant attribute facets ────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS "product_variants_attributes_gin"
  ON "product_variants" USING gin (attributes jsonb_path_ops);


-- ── Partial indexes for soft deletes ────────────────────────────────────────
-- Soft-deleted rows are dead weight in every hot index; excluding them keeps the
-- storefront's most frequent queries small.

CREATE INDEX IF NOT EXISTS "products_active_by_category"
  ON "products" ("tenantId", "categoryId") WHERE "deletedAt" IS NULL AND status = 'ACTIVE';

CREATE INDEX IF NOT EXISTS "product_variants_active"
  ON "product_variants" ("tenantId", "productId") WHERE "deletedAt" IS NULL AND "isActive" = true;

CREATE INDEX IF NOT EXISTS "orders_active_by_status"
  ON "orders" ("tenantId", status, "createdAt" DESC) WHERE "deletedAt" IS NULL;


-- ── Operational indexes ─────────────────────────────────────────────────────
-- Each one serves a query that runs on a schedule or on a hot screen.

-- The reservation sweeper: find unpaid orders whose hold has lapsed.
CREATE INDEX IF NOT EXISTS "orders_reservation_expiry"
  ON "orders" ("tenantId", "reservationExpiresAt")
  WHERE status = 'PENDING' AND "reservationExpiresAt" IS NOT NULL;

-- Refresh-token pruning and reuse-detection lookups.
CREATE INDEX IF NOT EXISTS "refresh_tokens_expiry_sweep"
  ON "refresh_tokens" ("expiresAt") WHERE "revokedAt" IS NULL;

-- Receivables ageing.
CREATE INDEX IF NOT EXISTS "credit_entries_due"
  ON "credit_ledger_entries" ("tenantId", "dueDate") WHERE type = 'INVOICE';

-- Embedding backfill: find products whose embedding is stale or missing.
CREATE INDEX IF NOT EXISTS "product_embeddings_source_hash"
  ON "product_embeddings" ("sourceHash");


-- ── pgvector HNSW index ─────────────────────────────────────────────────────
-- Guarded so the migration still applies on a database without pgvector — the
-- semantic-search leg is optional by design and degrades to lexical + trigram.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN
    EXECUTE '
      CREATE INDEX IF NOT EXISTS product_embeddings_embedding_hnsw
        ON product_embeddings USING hnsw (embedding vector_cosine_ops)
        WITH (m = 16, ef_construction = 64)
    ';
  ELSE
    RAISE NOTICE 'pgvector not installed - skipping HNSW index. Semantic search will degrade to lexical + trigram.';
  END IF;
END
$$;
