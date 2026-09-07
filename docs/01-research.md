# Phase 1.1 — Domain Research

> Everything below is a set of **stated assumptions and design premises**. They drive the
> data model and architecture. Where an assumption is load-bearing and I could not verify
> it, it is marked **[ASSUMPTION]** so you can correct it before Phase 2.

---

## 1. The business we are digitising

A traditional Indian hardware shop is not a boutique e-commerce store. It is a
**B2B-first distribution business** with a retail counter attached. Any model that treats
it as "Shopify for cement" will fail on contact with reality. The distinguishing
characteristics:

| Trait | Consequence for the product |
|---|---|
| ~60–80% of revenue comes from repeat contractors/builders, not walk-ins | Customer accounts, credit, repeat-order flows are core, not add-ons |
| Sales happen **on credit** (udhaar), settled weekly/monthly | Ledger, credit limit, outstanding, ageing buckets are first-class |
| Prices are negotiated per customer/per quantity | Price is not a single column — needs price tiers and per-customer overrides |
| Same physical item has many units (bag, kg, piece, running-foot, bundle, quintal) | Unit-of-measure + conversion factor on every stock line |
| Steel/cement prices move weekly; margins are 3–8% | Purchase price history matters; profit must be computed per-batch, not per-product |
| GST is mandatory, HSN-coded, and split CGST/SGST vs IGST by state | Tax engine keyed on HSN + place-of-supply, not a flat % |
| Delivery is own-fleet (tempo/pickup), not a courier API | In-house delivery module with OTP proof-of-delivery |
| Stock lives across shop-front, godown, and sometimes a second branch | Multi-warehouse from day one |
| A "quotation" precedes most large orders | Quotation → Order is the primary B2B funnel, not Cart → Checkout |

**The single most important insight:** the ERP is the product; the storefront is a channel
into it. If we build the storefront first and bolt on inventory, we will end up with two
sources of truth for stock. The data model below is therefore **inventory-ledger-first**.

---

## 2. Competitive positioning

| Product | What it does well | Gap we exploit |
|---|---|---|
| Zoho Inventory / Books | Solid accounting + GST | Generic; no construction-material domain (no BOQ, no TMT/cement units, no site delivery) |
| Vyapar / myBillBook | Cheap, mobile, huge Indian SMB adoption | Billing-only. No storefront, no B2B portal, no AI |
| Amazon Business / Moglix / Infra.Market | Big catalogue, credit | They are the *marketplace*. The shop is a supplier to them, not an owner. We sell the shop **its own** channel |
| Shopify + apps | Beautiful storefront | No Indian GST depth, no credit ledger, no godown/batch stock |

**Wedge:** the only product that gives a single hardware shop *both* a real ERP *and* its
own branded B2B storefront, with AI that understands construction materials.

---

## 3. Why the AI features are defensible (and how they actually work)

Each AI feature must reduce to a concrete, testable pipeline — not "call an LLM and hope".

| Feature | Real mechanism |
|---|---|
| Natural-language product search ("pipe for kitchen sink") | Hybrid retrieval: Postgres full-text (BM25-ish via `ts_rank`) **+** pgvector cosine similarity over product embeddings, fused with Reciprocal Rank Fusion. LLM only re-ranks the top ~50 and extracts filters (brand/size/budget) into structured JSON. |
| Voice shopping ("10 bags cement, 5 TMT bars") | Browser Web Speech API → transcript → Claude with **tool use** (`search_products`, `add_to_cart`) → cart built by real tool calls, not by parsing prose. Every line item is confirmed by the user before checkout. |
| Image search | Claude vision extracts structured attributes (category, material, colour, thread type, approximate size) → those attributes are embedded and matched against the same vector index. We do **not** need a bespoke CLIP model to ship v1. |
| Quote generator (PDF/Excel/BOQ/tender) | Files API upload → Claude structured output (`json_schema`) → line items with `{description, qty, unit}` → fuzzy-match each to catalogue SKUs with a confidence score → **human reviews and approves** before the quotation is issued. |
| Chatbot | RAG over the tenant's own catalogue + order data, with tool access to live stock and delivery ETA. Scoped strictly to one tenant. |

Model choice: **`claude-opus-5`** for extraction/reasoning (BOQ parsing, re-ranking, agentic
cart building) — these are low-volume, high-value calls where correctness dominates cost.
Embeddings come from a dedicated embedding provider (Claude has no embeddings endpoint);
`text-embedding-3-small`-class, 1536-dim, is the placeholder in the schema and is swappable.

**The AI never mutates business state directly.** Every AI action produces a *proposal*
(a draft cart, a draft quotation) that a human confirms. This is a hard architectural rule —
it is what makes the feature shippable to a business that runs on trust.

---

## 4. Assumptions requiring your confirmation

1. **[ASSUMPTION]** Single-country (India), single-currency (INR), GST-registered sellers only.
2. **[ASSUMPTION]** Money is stored as **integer paise** (`Int`/`BigInt`), never float. Quantities are `Decimal(18,3)` because cement/steel sell in fractional units.
3. **[ASSUMPTION]** Multi-tenancy is **shared-database, shared-schema, `tenantId` discriminator + Postgres Row-Level Security**. Justified in `02-architecture.md`.
4. **[ASSUMPTION]** Delivery is own-fleet. Third-party logistics (Delhivery/Shiprocket) is a Phase-8+ integration behind an adapter interface.
5. **[ASSUMPTION]** Accounting is *operational* (ledgers, invoices, GST returns data) — not double-entry bookkeeping. Tally/Zoho export is the escape hatch.
6. **[ASSUMPTION]** English + Hindi UI copy; the catalogue itself stays in English with Hindi synonyms in the search dictionary.

---

## 5. What we are deliberately NOT building in v1

Saying no is part of the architecture. Out of scope until explicitly requested:

- Double-entry general ledger / P&L statements (we produce the data; Tally consumes it)
- Manufacturing / bill-of-materials production
- POS hardware integration (thermal printers, cash drawers) — beyond a print-friendly invoice
- Marketplace mode (multiple sellers per storefront)
- Native mobile apps (the PWA covers the delivery partner and warehouse roles)
