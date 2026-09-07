# Phase 4 — Frontend (Storefront)

Implementation: [`apps/web/src`](../apps/web/src)

---

## 1. Verified

```
✓ tsc --noEmit                 0 errors
✓ next build                   10 routes, compiled clean
✓ routes served (live API)     / · /products · /login · /register · /cart
                               /checkout · /account/orders → all 200
✓ product page SSR             real data from the API in the HTML:
                               name, SKU CEM-UT-PPC-50, "50 kg bag", HSN 25232930
✓ login (browser-style)        httpOnly cookie set, path=/api/v1/auth
✓ refresh token NOT in body    delivered only via the cookie
✓ silent refresh               cookie alone mints a new access token
✓ rotation + reuse detection   replaying a rotated cookie → 401 TOKEN_REUSE_DETECTED
✓ family revocation            after reuse, the *valid* cookie dies too
✓ CORS                         disallowed origin → clean 403, not a 500
```

### The bug this run caught

**A disallowed CORS origin produced a 500 "unhandled error".** The `cors` package
convention of `callback(new Error(...))` lands in Express's error path as an untyped
throw, so the caller got an opaque 500 and the log recorded it as an unhandled
exception. A misconfigured `CORS_ORIGINS` is the single most common cause of a
frontend that cannot talk to its API, and it was producing the least useful possible
signal. Now it throws a typed `ForbiddenError` → clean 403 with the offending origin
in `details`.

Two smaller ones, both caught by the build rather than by reading:

- **Next.js rejects arbitrary exports from a `page.tsx`.** `STATUS_TONE` exported from
  the orders page failed the build with *"is not a valid Page export field"*. Moved to
  `lib/order-status.ts`. (I had already moved `AuthShell` out for the same reason — the
  build confirmed the instinct was right.)
- A full-width bracket typo (`images[0］`) in the metadata function, caught by `tsc`.

---

## 2. Rendering strategy

| Route | Rendering | Why |
|---|---|---|
| `/` | Static | Marketing. Must be instant and crawlable |
| `/products/[slug]` | **Server Component + ISR** (300s, tagged) | The most SEO-critical route. Name, specs, price and description are in the HTML |
| `/products` | Client + TanStack Query | Filter state lives in the URL; results are personal (tier pricing) |
| `/cart`, `/checkout`, `/account/*` | Client, auth-gated | Entirely personal; no cache value, no SEO value |

The product page ships an **island**: everything static renders on the server, and only
`purchase-panel.tsx` — variant choice, quantity, add-to-cart — hydrates, because only
that part depends on live stock and the signed-in customer's price tier.

Filter state is held in the **URL, not component state**. That makes every filtered view
shareable and bookmarkable, correct under the back button, and immune to being silently
reset by a refresh.

---

## 3. The token model

This is the part most worth scrutinising, because it is where a storefront usually leaks.

```
Access token   →  memory only (Zustand). Never localStorage.
Refresh token  →  httpOnly cookie, path=/api/v1/auth. JS cannot read it.
Page load      →  POST /auth/refresh with the cookie → new access token
```

Holding the access token in memory means it is gone on reload, and the app pays one
silent refresh per page load to get it back. That cost buys the removal of an entire
class of XSS token-theft bugs — an injected script can call the API as the user while
it runs, but it cannot exfiltrate a token to use later.

**`isReady` gates every redirect.** Without it, protected pages bounce to `/login` for
the few hundred milliseconds before the refresh resolves, which reads as a bug to anyone
who reloads their order history.

**Concurrent 401s share one in-flight refresh.** Ten parallel requests hitting an expired
token would otherwise fire ten rotations — and because the server does reuse detection,
nine of those look exactly like a stolen token and nuke the session. The client
deduplicates into a single refresh promise.

**StrictMode double-invoke is guarded.** React 18 fires effects twice in development;
without the `started` ref the bootstrap sends two refreshes and trips reuse detection on
the second. This would have looked like "the app randomly logs me out in dev".

**Open-redirect is closed.** `?next=` is honoured only when it starts with `/` and not
`//`, so `?next=https://evil.example` cannot turn the login page into a redirector.

---

## 4. Data layer

- **Query keys are structured** `[domain, scope, params]` and declared in one place, so
  invalidation can target exactly what changed.
- **Mutations return the new state and seed the cache directly** (`setQueryData`) rather
  than invalidating — the cart endpoints already return the full cart, so refetching
  would be a wasted round trip.
- **Mutations never auto-retry.** "Place order" is not idempotent from the user's point
  of view, and a silent retry after a timeout can duplicate an order.
- **Queries don't retry 4xx.** Retrying a 401 or 422 wastes time and delays the error the
  user needs to see.
- **`qc.clear()` on login and logout.** The cache may hold the previous user's cart and
  orders; showing those to a new session is a data leak, and on a shared shop-counter
  machine that is a realistic scenario.

---

## 5. Domain-specific UI decisions

**Three distinct cart warnings, not one.** `isOutOfStock`, `exceedsAvailable` and
`priceChanged` each get their own message because the user's next action differs: remove
the line, reduce the quantity, or simply acknowledge. A generic "there's a problem with
your cart" forces them to work it out.

**Price drift is shown, never silently applied.** The cart records the price at
add-time and the API returns the live price; when they differ the customer is told. A
contractor who watches ₹3,950 become ₹4,100 between adding and paying, with no notice,
does not come back.

**Quantity steps are enforced in the control.** Steel ships in bundles of ten and wire in
90 m coils. The API rejects a non-multiple; the stepper makes it impossible to compose
one, so the user never hits that error.

**Changing variant resets quantity to that variant's minimum.** Carrying "10" from a
50 kg bag over to a variant sold by the tonne would silently produce a nonsense order.

**Stock is exposed as a boolean on listings, a number only when low.** Publishing exact
stock levels to an anonymous storefront hands competitors commercially sensitive data;
the customer only needs to know whether they can buy, and "only 8 left" when it matters.

**The tracking timeline is driven by `statusHistory`, not inferred from the current
status.** A cancelled or returned order shows what actually happened rather than a
fictional happy path.

---

## 6. Also delivered: the address endpoint

Checkout needs saved addresses, which I listed as a known gap at the end of Phase 3.
Rather than stub it, `POST/GET/DELETE /addresses` is now built:

- `stateCode` is validated against the real set of Indian GST state codes — it decides
  CGST+SGST versus IGST on every invoice raised against that address, so a free-text
  state name is not good enough.
- Exactly one default is maintained transactionally; the first address saved becomes the
  default whether or not the box was ticked, so checkout always has something preselected.
- Delete is **soft** — past orders reference the row and their invoices must keep
  resolving.

---

## 7. Known gaps

1. **Not visually verified.** There is no browser or screenshot tool in this environment.
   Every route was fetched and asserted on content, and the build type-checks — but
   layout, motion and responsive behaviour have not been *seen*. Run `npm run dev` and
   click through before Phase 5.
2. **Tenant comes from an env var.** `NEXT_PUBLIC_TENANT_ID` stands in for host-based
   resolution (subdomain / custom domain → tenant). Every request already sends the
   header, so Phase 5 replaces the resolver, not the call sites.
3. **Types are hand-written** in `lib/types.ts`, duplicating shapes the API already
   knows. The fix is a shared `packages/contracts` of Zod schemas both sides import.
   Deferred to Phase 5, when the admin surface doubles the shape count and the
   duplication starts to actually hurt.
4. **Razorpay checkout is not wired.** The order is placed and the API mints a gateway
   order, but the Razorpay web SDK is not loaded, so `ONLINE` currently leaves the order
   unpaid. COD and credit work end to end.
5. **`<img>` instead of `next/image`.** Product images come from Cloudinary at arbitrary
   URLs; wiring the loader and blur placeholders belongs with real image upload in
   Phase 5.
6. **Anonymous carts are not supported.** The cart requires a session. Merging a
   cookie-keyed guest cart at login is modelled in the schema (`Cart.sessionId`) but not
   implemented.
7. **No wishlist, reviews, or Q&A UI** — modelled and endpoint-ready, not built.

---

## 8. Running it

```bash
# terminal 1 — API
cd apps/api && npm run dev

# terminal 2 — web
cd apps/web && npm run dev      # http://localhost:3000
```

`apps/web/.env.local`:

```
NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1
NEXT_PUBLIC_TENANT_ID=<tenant id printed by the seed script>
```
