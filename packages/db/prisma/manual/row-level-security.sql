-- ============================================================================
--  Row-Level Security — tenant isolation, defence layer 3
--
--  ⚠️  THIS IS NOT IN THE AUTOMATIC MIGRATION CHAIN, AND MUST NOT BE APPLIED
--      UNTIL THE PREREQUISITE BELOW IS DONE. Applying it to the code as it
--      stands today will make most of the application return zero rows.
--
--  ── Why it is not enabled ──────────────────────────────────────────────────
--
--  The policies below key on `current_setting('app.tenant_id')`. That GUC is
--  set by `withTenantTransaction()` via `SET LOCAL`, which means it is only
--  present inside a transaction opened by that helper.
--
--  Today a large amount of read traffic does NOT go through it:
--
--    • Controllers call `prisma.order.findMany(...)` directly
--    • Analytics uses `prisma.$queryRaw` with an explicit tenantId parameter
--    • The retrieval layer does the same
--
--  Those queries are already tenant-safe — layer 1 (the Prisma client
--  extension) injects `tenantId`, and the raw queries pass it explicitly — but
--  they run with no `app.tenant_id` set. Under `FORCE ROW LEVEL SECURITY` the
--  policy would evaluate `current_setting(...)` as NULL, match nothing, and
--  every one of those endpoints would silently return an empty result.
--
--  Shipping a security control that breaks the product is worse than shipping a
--  documented gap, so this file states the prerequisite plainly instead.
--
--  ── Prerequisite ──────────────────────────────────────────────────────────
--
--  Route every tenant-scoped database read through a context that sets the GUC.
--  Two viable approaches:
--
--    A. Wrap all reads in `withTenantTransaction()`. Correct, but makes every
--       read a transaction — measure the cost before committing to it.
--
--    B. Set the GUC per checked-out connection instead of per transaction, via
--       a pool-level hook, and verify it survives PgBouncer in transaction
--       pooling mode (it does not, with `SET` — only `SET LOCAL` inside an
--       explicit transaction is safe there). This is the reason (A) is the
--       conservative default.
--
--  Then apply this file and run the verification block at the bottom.
--
--  ── ⚠️ The app must NOT connect as a superuser ─────────────────────────────
--
--  `FORCE ROW LEVEL SECURITY` makes policies apply to the table *owner*. It does
--  NOT make them apply to a **superuser** or any role with BYPASSRLS — those
--  bypass RLS unconditionally, and Postgres gives no warning that it is
--  happening. Applied under a superuser connection, every policy in this file is
--  decorative: the queries all still return every tenant's rows.
--
--  This was confirmed by running this file, not by reading the manual. As the
--  local superuser, tenants A and B each saw all rows and a cross-tenant INSERT
--  succeeded. Re-run as a non-superuser role, the same statements gave:
--
--      A sees 2 · B sees 2 · unscoped sees 0
--      cross-tenant INSERT  → ERROR: new row violates row-level security policy
--      cross-tenant UPDATE  → UPDATE 0
--      platform-default notification template → readable, not writable
--
--  Railway's default Postgres role IS a superuser. So enabling RLS there without
--  also creating a dedicated non-superuser application role is a no-op that
--  looks like a security control. Create one:
--
--      CREATE ROLE hardware_app LOGIN PASSWORD '...';
--      GRANT USAGE ON SCHEMA public TO hardware_app;
--      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO hardware_app;
--      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO hardware_app;
--      ALTER DEFAULT PRIVILEGES IN SCHEMA public
--        GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO hardware_app;
--
--  ...point `DATABASE_URL` at it, and keep the superuser role for migrations
--  only (`prisma migrate deploy` needs DDL rights the app role must not have).
--
--  ── What it buys ───────────────────────────────────────────────────────────
--
--  Layers 1 and 2 (client extension, tenantId-leading indexes) are active today
--  and are what actually prevents cross-tenant reads — the Phase 7 test suite
--  covers them with two real tenants. This layer is the backstop for the case
--  where someone writes a raw query and forgets the predicate. It is defence in
--  depth, not the only defence.
-- ============================================================================

-- ── Helper ──────────────────────────────────────────────────────────────────
-- `true` as the second argument makes current_setting return NULL rather than
-- raising when the GUC is unset, so the policy can decide what to do about it.
CREATE OR REPLACE FUNCTION current_tenant_id()
  RETURNS uuid
  LANGUAGE sql
  STABLE
AS $$
  SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid
$$;

-- ── Policies ────────────────────────────────────────────────────────────────
-- Applied to every table carrying a tenantId column. The list mirrors
-- TENANT_SCOPED_MODELS in apps/api/src/lib/prisma.ts — if you add a model
-- there, add it here.
--
-- FORCE is used so the policy applies even to the table owner. Without it, the
-- role that owns the tables (which is what the app usually connects as on a
-- managed Postgres) bypasses RLS entirely and the whole exercise is decorative.

DO $$
DECLARE
  t text;
  tenant_tables text[] := ARRAY[
    'tenant_settings','tenant_domains','feature_flags','subscriptions','memberships',
    'customer_profiles','addresses',
    'categories','brands','tax_rates','products','product_variants',
    'price_tiers',
    'warehouses','stock_items','stock_batches','stock_movements','stock_transfers','stock_adjustments',
    'suppliers','purchase_orders','goods_receipts','supplier_invoices',
    'carts','wishlists',
    'orders','invoices','payments','refunds','credit_ledger_entries',
    'return_requests','shipments','delivery_tasks',
    'document_uploads','quotations',
    'search_synonyms','search_query_logs','ai_interactions',
    'reviews','product_questions',
    'expense_categories','expenses',
    'notifications','audit_logs','number_sequences'
  ];
BEGIN
  FOREACH t IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);

    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);

    -- USING governs what rows are visible; WITH CHECK governs what may be
    -- written. Both are required: without WITH CHECK, a tenant could INSERT a
    -- row belonging to another tenant even though it could not read it back.
    EXECUTE format($p$
      CREATE POLICY tenant_isolation ON %I
        USING ("tenantId" = current_tenant_id())
        WITH CHECK ("tenantId" = current_tenant_id())
    $p$, t);
  END LOOP;
END
$$;

-- ── Special case: notification_templates ────────────────────────────────────
-- The only table in the schema whose `tenantId` is nullable, and deliberately
-- so: NULL means a platform-default template that every tenant inherits and may
-- override. The uniform policy above would hide those defaults, so this table
-- gets its own — readable if it is mine OR a platform default, writable only if
-- it is mine.
--
-- This is also why `NotificationTemplate` is absent from TENANT_SCOPED_MODELS in
-- apps/api/src/lib/prisma.ts. That omission is correct, not an oversight:
-- injecting `tenantId = X` there would make the defaults invisible.

ALTER TABLE "notification_templates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notification_templates" FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation ON "notification_templates";

CREATE POLICY tenant_isolation ON "notification_templates"
  USING ("tenantId" = current_tenant_id() OR "tenantId" IS NULL)
  -- No `OR IS NULL` in WITH CHECK: a tenant must never be able to create or
  -- edit a platform-wide default that every other tenant would then inherit.
  WITH CHECK ("tenantId" = current_tenant_id());

-- ── Verification ────────────────────────────────────────────────────────────
-- Run this after applying. It must print two rows for tenant A and zero for
-- tenant B, from the same connection.
--
--   BEGIN;
--     SET LOCAL app.tenant_id = '<tenant-a-uuid>';
--     SELECT count(*) AS visible_to_a FROM products;
--     SET LOCAL app.tenant_id = '<tenant-b-uuid>';
--     SELECT count(*) AS visible_to_b FROM products;
--   ROLLBACK;
--
-- And this must return 0 — proof that an unscoped connection sees nothing:
--
--   SELECT count(*) FROM products;   -- no app.tenant_id set
--
-- ── Rollback ────────────────────────────────────────────────────────────────
-- If something is wrong, this reverses it completely:
--
--   DO $$ DECLARE t text; BEGIN
--     FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='public' LOOP
--       EXECUTE format('ALTER TABLE %I NO FORCE ROW LEVEL SECURITY', t);
--       EXECUTE format('ALTER TABLE %I DISABLE ROW LEVEL SECURITY', t);
--     END LOOP;
--   END $$;
