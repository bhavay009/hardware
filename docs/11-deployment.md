# Phase 8 — Deployment

```
apps/api/Dockerfile               multi-stage build, non-root, tini, healthcheck
apps/api/.dockerignore
railway.toml                      API service: build, migrate-on-start, healthcheck
apps/web/vercel.json              region, security headers, permissions policy
.github/workflows/ci.yml          test on every push and PR
.github/workflows/deploy.yml      deploy on green CI on main
packages/db/prisma/manual/row-level-security.sql   opt-in, NOT auto-applied
```

---

## 1. Topology

```
                    ┌─────────────────────┐
   browser ────────▶│  Vercel (bom1)      │   Next.js 15, RSC + client islands
                    │  apps/web           │
                    └──────────┬──────────┘
                               │ HTTPS, credentials: include
                               ▼
                    ┌─────────────────────┐
                    │  Railway            │   Express API, in-process scheduler
                    │  apps/api           │
                    └────┬───────────┬────┘
                         │           │
              ┌──────────▼──┐   ┌────▼─────────┐
              │ Postgres 16 │   │ Redis        │
              │ + pgvector  │   │ rate limits  │
              └─────────────┘   └──────────────┘
```

Both regions are `ap-south-1`/`bom1`. The users are in India; a 200ms
trans-Atlantic round trip on every API call is the single easiest latency win
available and it costs nothing to take.

---

## 2. Environment variables

### API (Railway)

| Variable | Required | Default | Notes |
|---|---|---|---|
| `NODE_ENV` | ✅ | `development` | Must be `production`. Controls cookie `Secure`, Prisma logging, error detail |
| `PORT` | — | `4000` | Railway injects this; do not hardcode |
| `DATABASE_URL` | ✅ | — | Railway's Postgres reference variable. Add `?connection_limit=10` if you scale replicas |
| `JWT_ACCESS_SECRET` | ✅ | — | ≥32 chars. `openssl rand -base64 48`. **Rotating this logs everyone out** |
| `JWT_ACCESS_TTL` | — | `15m` | Short by design; the refresh token carries the session |
| `REFRESH_TOKEN_TTL_DAYS` | — | `30` | |
| `CORS_ORIGINS` | ✅ | `http://localhost:3000` | Comma-separated. Must list the exact Vercel production domain — a missing entry gives a clean 403, not a mystery |
| `COOKIE_DOMAIN` | ✅ in prod | — | e.g. `.hardwareos.in`. Without it the refresh cookie is host-only and breaks across subdomains |
| `REDIS_URL` | ⚠️ in prod | — | Rate limiting falls back to per-instance memory without it — meaning the effective limit multiplies by replica count |
| `ANTHROPIC_API_KEY` | — | — | Unset ⇒ AI features return a typed "not configured" error; everything else works |
| `EMBEDDING_API_KEY` | — | — | Unset ⇒ hybrid retrieval drops the semantic leg, keeps lexical + trigram |
| `EMBEDDING_MODEL` | — | `text-embedding-3-small` | Changing it invalidates every stored embedding — see § 7 |
| `RAZORPAY_KEY_ID` / `_SECRET` / `_WEBHOOK_SECRET` | — | — | Payment routes 503 without them |
| `ENABLE_SCHEDULER` | — | `true` | Safe on every replica; jobs are advisory-lock guarded |
| `DISABLE_RATE_LIMIT` | — | `false` | **Never in production.** Load-testing only |
| `LOG_LEVEL` | — | `info` | |

### Web (Vercel)

| Variable | Required | Notes |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | ✅ | Include `/api/v1`. Public — it ends up in the browser bundle |
| `NEXT_PUBLIC_TENANT_ID` | ✅ | Baked in at build time, so **changing it requires a rebuild**, not just a redeploy |

Both are `NEXT_PUBLIC_`, so neither may ever hold a secret. Nothing else in the
web app reads `process.env` at runtime.

---

## 3. First deploy

```bash
# 1 — Postgres. pgvector must exist BEFORE the first migration runs, because
#     the init migration declares a vector(1536) column.
railway add --database postgres
railway connect postgres
  CREATE EXTENSION IF NOT EXISTS vector;
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
  \q

# 2 — Redis
railway add --database redis

# 3 — API service
railway up                      # railway.toml drives the build
railway variables --set NODE_ENV=production \
                  --set JWT_ACCESS_SECRET="$(openssl rand -base64 48)" \
                  --set CORS_ORIGINS="https://shop.example.in" \
                  --set COOKIE_DOMAIN=".example.in"
# DATABASE_URL and REDIS_URL: use Railway reference variables, not pasted strings

# 4 — Seed the first tenant (once, deliberately, not from the start command)
railway run npm run db:seed --workspace=@hardware-erp/db

# 5 — Web
cd apps/web && vercel link && vercel --prod
```

`pg_trgm` and `vector` are `CREATE EXTENSION` statements, which need superuser
on most managed Postgres. Railway's default role has it; a hardened provider may
not, in which case both must be enabled by the provider before step 3. The
hardening migration degrades gracefully without `vector` (it skips the HNSW
index and logs a NOTICE) but **not** without `pg_trgm` — the trigram indexes
fail hard, which is correct, since typo-tolerant search is not optional.

---

## 4. How a deploy actually proceeds

1. Push to `main` → **CI** runs: install, generate, apply schema against
   `pgvector/pgvector:pg16`, typecheck, test API, test web, build both.
2. **Deploy** starts only on CI success, on the *same SHA CI tested* — not on
   whatever `main` points at by then.
3. Railway builds the image, starts the container. The start command runs
   `prisma migrate deploy` first; migrations are idempotent and only pending
   ones apply.
4. Railway polls `/ready`. The new revision takes traffic only after a 200.
5. The workflow then checks `/ready` again from outside the platform — the thing
   a user actually experiences — for up to 5 minutes.
6. `report` fails the run if API and web did not both succeed, so a partial
   release cannot show up as a green checkmark on one of two jobs.

### The two probes are different on purpose

| | `/health` | `/ready` |
|---|---|---|
| Question | "is this process alive" | "should this instance get traffic" |
| Touches the database | **no** | yes |
| Failure means | restart the container | remove from the load balancer |

Verified against a live process: with the database dropped out from under a
running API, `/health` stayed 200 and `/ready` returned
`503 {"status":"not-ready","reason":"database unreachable"}`. If `/health`
checked the database, a 30-second Postgres blip would make the orchestrator kill
every healthy instance simultaneously — the classic way a small database
incident becomes a total outage.

Booting against a **non-existent** database behaves differently and also
correctly: fail fast with a FATAL log and Prisma's `P1003`. That is a
misconfiguration, not a blip, and Railway retries then fails the deploy visibly
rather than parking a dead container behind a healthcheck.

---

## 5. Rollback

**Application code** — Railway keeps previous deployments; roll back from the
dashboard or `railway redeploy <deployment-id>`. Vercel: promote the previous
production deployment. Both are instant and neither touches the database.

**Migrations do not roll back.** `prisma migrate deploy` has no down step, and
adding one would be a lie — a `DROP COLUMN` cannot restore the data it dropped.
The rule that makes rollback safe is therefore in how migrations are *written*:

> **Every schema change must be backward-compatible with the previous release.**
> Add columns nullable or with a default. Never rename in one step — add, backfill,
> dual-write, then drop in a *later* release. Never drop a column the currently
> deployed code still reads.

Follow that and rolling the code back is always safe, because the old code runs
fine against the new schema. Break it and rollback requires a restore from
backup, which means losing every write since the deploy.

**If a migration fails halfway**, the deploy stops and the old revision keeps
serving — Railway never routes to a container that did not pass `/ready`.
Postgres DDL is transactional, so a failed statement rolls back its own
migration file. But **each file is its own transaction**: in a multi-file deploy
the earlier files stay applied. That is exactly what happened while building the
hardening migration — a non-immutable generated-column expression aborted the
file after the CHECK constraints had already committed, leaving constraints
applied and indexes not. Recovery was a fresh database and a re-run. In
production the equivalent is: fix forward with a new migration, and treat
`_prisma_migrations` as the source of truth for what actually landed.

---

## 6. Observability

What exists:

- **Structured JSON logs** (pino) with a `requestId` on every line, propagated
  through async context into service and job logs. Railway aggregates them.
- **`/ready`** as the health signal, checked by both the platform and CI.
- **Audit log** — a database table, not a log stream, covering every
  state-changing action with actor, tenant, before/after. This is the one that
  answers "who cancelled that order", and it is queryable.
- **Scheduler logs** — each of the four jobs logs a one-line summary with
  duration. `reconcile-stock-ledger` logs at `error` level if the ledger
  invariant is violated, which is the alert that matters most in this system: it
  means cached stock and the movement ledger have diverged and the numbers on
  screen are not trustworthy.

What does not exist yet, honestly:

- **No error tracking service.** Sentry would be roughly an hour: `@sentry/node`
  in `index.ts` before the error handler, `@sentry/nextjs` on the web side. It
  was not added because wiring an SDK I cannot see fire is how you ship a
  reporter that silently reports nothing.
- **No metrics endpoint.** No `/metrics`, no request histograms, no pool gauges.
  Log-derived metrics cover the basics; real SLOs need Prometheus.
- **No alerting.** The stock-drift error logs to stderr and nothing pages.
- **No uptime monitor.** An external check on `/ready` (Better Stack, Pingdom)
  is the cheapest next thing to add.

---

## 7. Operational notes

**Reservation expiry is load-bearing.** `expire-stale-reservations` runs every
5 minutes. If the scheduler is off on every replica, abandoned checkouts hold
stock forever and the shop stops being able to sell items it physically has.
Confirm at boot: the log line `scheduler started` lists all four job names.

**Changing `EMBEDDING_MODEL` invalidates the whole embedding table.** Vectors
from different models are not comparable, and cosine distance between them is
noise, not similarity. Re-embed the catalogue before or immediately after the
switch; `product_embeddings.sourceHash` is what the backfill uses to find stale
rows.

**The Prisma CLI is a production dependency, deliberately.** The start command
runs `migrate deploy`, so the CLI must exist in an image that has already run
`npm prune --omit=dev`. It did survive the prune before this was made explicit —
but only because `@prisma/client` lists `prisma` as a peer dependency and npm
auto-installs peers. That is an implicit arrangement to hang a production boot
on, so `prisma` is now declared where it is actually needed. The start command
also calls `node_modules/.bin/prisma` directly rather than `npx prisma`: `npx`
silently *downloads* a package it cannot find, which would turn a missing
dependency into a slow, network-dependent boot instead of an immediate failure.

**Scaling replicas** is safe: the scheduler's advisory locks mean only one
instance runs each job. But scale Redis in first — without `REDIS_URL` the rate
limiter is per-instance memory, so three replicas silently mean three times the
intended limit.

**Connection pool.** Prisma defaults to `num_cpus * 2 + 1` per instance. Railway
Postgres allows ~100 connections; with 4 replicas on 2-CPU containers that is 20
of them, which is comfortable. Past ~8 replicas, set `connection_limit`
explicitly or add PgBouncer — and if you add PgBouncer in transaction pooling
mode, note that `withTenantTransaction`'s `SET LOCAL` is safe there but a plain
`SET` would not be.

**Row-Level Security is written but not enabled.** See
`packages/db/prisma/manual/row-level-security.sql`. Tenant isolation today rests
on the Prisma client extension and tenantId-leading indexes — both active, both
covered by tests with two real tenants. RLS is the third layer, and turning it on
requires first routing every tenant-scoped read through a context that sets
`app.tenant_id`; a large amount of read traffic (controllers, raw analytics,
retrieval) does not do that yet and would return zero rows under
`FORCE ROW LEVEL SECURITY`. The file explains the prerequisite, ships the
policies, and includes verification and rollback blocks. Shipping it disabled
with an honest note is better than shipping a security control that breaks the
product, and better than quietly pretending the layer exists.

The SQL itself **was executed**, against a throwaway copy of the schema, and the
run changed the file. Two findings:

1. **Superusers bypass RLS even with `FORCE`.** As the local superuser, both
   tenants saw every row and a cross-tenant `INSERT` succeeded — the policies
   were completely inert, silently. Re-run as a non-superuser role the same
   statements gave `A sees 2 · B sees 2 · unscoped sees 0`, a blocked
   cross-tenant `INSERT`, and `UPDATE 0` on another tenant's row.
   **Railway's default Postgres role is a superuser**, so enabling RLS there
   without first creating a dedicated application role would be a no-op that
   looks like a control. The role SQL is in the file.
2. **`notification_templates` needed its own policy.** It is the one table whose
   `tenantId` is nullable — NULL means a platform default that every tenant
   inherits — so the uniform policy would have hidden the defaults. It now reads
   `mine OR platform default` and writes `mine only`, verified both ways. This is
   also why the model is deliberately absent from `TENANT_SCOPED_MODELS`.

---

## 8. What could not be verified in this environment

Stated plainly, because a deployment doc that implies more testing than happened
is worse than no doc.

| Artefact | Status |
|---|---|
| `Dockerfile` | **Never built** — no Docker daemon available. Written against the node:22-slim multi-stage pattern; each command (`npm ci --ignore-scripts`, `prisma generate`, `tsc && tsc-alias`, `npm prune --omit=dev`) was verified to work on the host, but the layer sequence, the `USER node` permissions and the HEALTHCHECK were not exercised. **Run `docker build -f apps/api/Dockerfile .` once before trusting the first deploy.** |
| `deploy.yml` | **Never run** — no GitHub remote. YAML parses; job graph, `workflow_run` gating and the SHA pinning are correct by inspection. The Railway and Vercel CLI invocations are from their documented CI usage, not from an observed run |
| `railway.toml` | Not applied to a Railway project |
| `vercel.json` | Not applied to a Vercel project |
| RLS migration | **Executed and verified** on a throwaway schema copy, as both a superuser and a non-superuser (§ 7). Deliberately *not* applied to the dev or production database, since the app does not yet route every read through `withTenantTransaction` |
| The UI | **Never seen.** No browser or screenshot tool in this environment. Every visual claim across Phases 2, 4, 5 and 6 is an assertion about code, not an observation of rendering |
| Live Claude calls | **Never made.** No `ANTHROPIC_API_KEY`. Retrieval was verified independently against a real database (9/9 on the typo/synonym set); prompt quality was not |
| pgvector locally | Homebrew ships it for PG 17/18 only; this machine runs 15. Local migrations swap `vector(1536)` → `bytea`. CI runs `pgvector/pgvector:pg16` and applies the real migration unmodified — that is where the schema is exercised as production will see it |

Everything else in this document — the probes, the scheduler, graceful
shutdown, the migration failure mode, `P1003` on a missing database — was
observed against a live process and a live Postgres.
