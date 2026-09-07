import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { embeddingConfig, embeddingsConfigured } from "./client";

/**
 * Hybrid retrieval.
 *
 * Three independent recall strategies, fused with Reciprocal Rank Fusion:
 *
 *   1. **Lexical** — Postgres full-text over name + keywords + description.
 *      Finds "UltraTech" when you type "ultratech".
 *   2. **Trigram** — `pg_trgm` similarity. Survives "bathrom", "cemant",
 *      "jaquar" vs "jaquer" — which is most of what a phone keyboard produces
 *      on a construction site.
 *   3. **Vector** — pgvector cosine over product embeddings. This is the one
 *      that connects "pipe for kitchen sink" to a CPVC elbow, because no word
 *      in the query appears in the product name.
 *
 * RRF rather than a weighted score sum: the three strategies produce scores on
 * incompatible scales (ts_rank ~0–1, trigram similarity 0–1, cosine distance
 * 0–2), and normalising them against each other is guesswork that silently
 * changes as the catalogue grows. RRF only uses *rank*, so it is scale-free.
 *
 * **Vector search is optional.** If the pgvector extension or the embedding
 * provider is absent, that leg is skipped and the other two still answer. A
 * store without an embeddings key gets worse semantic recall, not an outage.
 */

const RRF_K = 60; // standard damping constant; larger = flatter rank influence

export interface RetrievedProduct {
  productId: string;
  variantId: string;
  sku: string;
  name: string;
  variantName: string;
  brand: string | null;
  category: string;
  unit: string;
  sellingPrice: number;
  mrp: number;
  available: string;
  score: number;
  matchedBy: string[];
}

interface RankedRow {
  variantId: string;
  rank: number;
}

/* ── Synonym expansion ──────────────────────────────────────────────────── */

/**
 * Expand a query with the tenant's own synonym dictionary before it reaches any
 * of the three strategies. This is what lets a shop teach the search its
 * customers' local vocabulary without retraining anything.
 */
export async function expandQuery(tenantId: string, query: string): Promise<string[]> {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];

  const synonyms = await prisma.searchSynonym.findMany({
    where: { tenantId, isActive: true, term: { in: terms } },
    select: { term: true, synonyms: true },
  });

  const expanded = new Set(terms);
  for (const s of synonyms) for (const syn of s.synonyms) {
    // Multi-word synonyms ("cement bag") contribute their individual words —
    // the tsquery is built from single lexemes.
    for (const word of syn.toLowerCase().split(/\s+/)) expanded.add(word);
  }
  return [...expanded];
}

/**
 * Build an OR-ed tsquery from the expanded terms.
 *
 * This matters more than it looks. `websearch_to_tsquery` **ANDs** terms by
 * default, so feeding it an expanded query makes the search *stricter* — the
 * exact opposite of what expansion is for. Expanding "bori" to
 * "bori bag cement" and then requiring all three matches nothing, while the
 * unexpanded query would at least have matched on "bori".
 *
 * Terms are stripped to alphanumerics before being joined with `|`, because
 * `to_tsquery` has its own syntax (`&`, `|`, `!`, `:`) and a raw apostrophe or
 * colon from user input throws a syntax error rather than returning no rows.
 */
function buildTsQuery(terms: string[]): string {
  const safe = terms
    .map((t) => t.replace(/[^a-z0-9]/gi, ""))
    .filter((t) => t.length > 1);
  return safe.join(" | ");
}

/* ── Strategy 1: lexical ────────────────────────────────────────────────── */

async function lexicalSearch(
  tenantId: string,
  tsQuery: string,
  limit: number,
): Promise<RankedRow[]> {
  if (!tsQuery) return [];

  const rows = await prisma.$queryRaw<Array<{ variantId: string }>>`
    SELECT v.id AS "variantId"
    FROM products p
    JOIN product_variants v ON v."productId" = p.id
    LEFT JOIN brands b ON b.id = p."brandId"
    WHERE p."tenantId" = ${tenantId}::uuid
      AND p."deletedAt" IS NULL AND p.status = 'ACTIVE'
      AND v."deletedAt" IS NULL AND v."isActive" = true
      AND to_tsvector('simple',
            coalesce(p.name,'') || ' ' ||
            coalesce(b.name,'') || ' ' ||
            coalesce(array_to_string(p."searchKeywords",' '),'') || ' ' ||
            coalesce(p."shortDescription",'') || ' ' ||
            coalesce(v.name,'') || ' ' || coalesce(v.sku,'')
          ) @@ to_tsquery('simple', ${tsQuery})
    ORDER BY ts_rank(
      to_tsvector('simple',
        coalesce(p.name,'') || ' ' || coalesce(b.name,'') || ' ' ||
        coalesce(array_to_string(p."searchKeywords",' '),'')),
      to_tsquery('simple', ${tsQuery})
    ) DESC
    LIMIT ${limit}
  `;
  return rows.map((r, i) => ({ variantId: r.variantId, rank: i + 1 }));
}

/* ── Strategy 2: trigram (typo tolerance) ───────────────────────────────── */

async function trigramSearch(
  tenantId: string,
  query: string,
  limit: number,
): Promise<RankedRow[]> {
  // `word_similarity`, not `similarity`.
  //
  // `similarity('UltraTech PPC Cement', 'cemant')` is low, because it compares
  // the whole string — the longer the product name, the more a single mistyped
  // word is diluted, so typo tolerance silently stops working on exactly the
  // descriptive names a hardware catalogue is full of.
  //
  // `word_similarity` scores the query against the best-matching *extent*
  // within the target, so "cemant" still matches the word "Cement" inside a
  // longer name. `<%` is its threshold operator (pg_trgm.word_similarity_threshold).
  const rows = await prisma.$queryRaw<Array<{ variantId: string }>>`
    SELECT v.id AS "variantId",
           GREATEST(
             word_similarity(${query}, p.name),
             word_similarity(${query}, v.name),
             word_similarity(${query}, v.sku),
             word_similarity(${query}, coalesce(b.name,''))
           ) AS sim
    FROM products p
    JOIN product_variants v ON v."productId" = p.id
    LEFT JOIN brands b ON b.id = p."brandId"
    WHERE p."tenantId" = ${tenantId}::uuid
      AND p."deletedAt" IS NULL AND p.status = 'ACTIVE'
      AND v."deletedAt" IS NULL AND v."isActive" = true
      AND (
        ${query} <% p.name
        OR ${query} <% v.name
        OR ${query} <% v.sku
        OR ${query} <% coalesce(b.name,'')
      )
    ORDER BY sim DESC
    LIMIT ${limit}
  `;
  return rows.map((r, i) => ({ variantId: r.variantId, rank: i + 1 }));
}

/* ── Strategy 3: vector (semantic) ──────────────────────────────────────── */

/**
 * Embed text with the configured provider.
 *
 * Deliberately provider-agnostic and behind a feature check: Claude has no
 * embeddings endpoint, so this is the one place the stack depends on a second
 * vendor. Returning null (rather than throwing) is what makes the vector leg
 * optional.
 */
export async function embed(text: string): Promise<number[] | null> {
  if (!embeddingsConfigured) return null;

  try {
    const res = await fetch(`${embeddingConfig.baseUrl}/embeddings`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${embeddingConfig.apiKey}`,
      },
      body: JSON.stringify({ model: embeddingConfig.model, input: text }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      logger.warn({ status: res.status }, "embedding request failed");
      return null;
    }
    const body = (await res.json()) as { data?: Array<{ embedding: number[] }> };
    return body.data?.[0]?.embedding ?? null;
  } catch (err) {
    // Never let the embedding provider take down search.
    logger.warn({ err }, "embedding provider unreachable — falling back to lexical search");
    return null;
  }
}

/** Cached per process: pgvector either exists in this database or it does not. */
let pgvectorAvailable: boolean | null = null;

async function hasPgvector(): Promise<boolean> {
  if (pgvectorAvailable !== null) return pgvectorAvailable;
  try {
    const rows = await prisma.$queryRaw<Array<{ exists: boolean }>>`
      SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') AS exists
    `;
    pgvectorAvailable = rows[0]?.exists ?? false;
  } catch {
    pgvectorAvailable = false;
  }
  if (!pgvectorAvailable) {
    logger.info("pgvector not installed — semantic search leg disabled");
  }
  return pgvectorAvailable;
}

async function vectorSearch(
  tenantId: string,
  query: string,
  limit: number,
): Promise<RankedRow[]> {
  if (!(await hasPgvector())) return [];

  const vector = await embed(query);
  if (!vector) return [];

  try {
    // `<=>` is pgvector's cosine-distance operator; lower is closer.
    const literal = `[${vector.join(",")}]`;
    const rows = await prisma.$queryRawUnsafe<Array<{ variantId: string }>>(
      `SELECT v.id AS "variantId"
       FROM product_embeddings pe
       JOIN products p ON p.id = pe."productId"
       JOIN product_variants v ON v."productId" = p.id AND v."isDefault" = true
       WHERE p."tenantId" = $1::uuid
         AND p."deletedAt" IS NULL AND p.status = 'ACTIVE'
       ORDER BY pe.embedding <=> $2::vector
       LIMIT $3`,
      tenantId,
      literal,
      limit,
    );
    return rows.map((r, i) => ({ variantId: r.variantId, rank: i + 1 }));
  } catch (err) {
    logger.warn({ err }, "vector search failed — continuing without it");
    return [];
  }
}

/* ── Fusion ─────────────────────────────────────────────────────────────── */

/**
 * Reciprocal Rank Fusion: score = Σ 1 / (k + rank) across strategies.
 *
 * An item ranked 1st by one strategy and absent from the others still scores
 * well; an item ranked mid-table by all three scores better still. That is the
 * behaviour we want — agreement between independent signals is stronger
 * evidence than a single confident hit.
 */
function fuse(lists: Array<{ name: string; rows: RankedRow[] }>): Map<string, { score: number; matchedBy: string[] }> {
  const fused = new Map<string, { score: number; matchedBy: string[] }>();

  for (const { name, rows } of lists) {
    for (const row of rows) {
      const existing = fused.get(row.variantId) ?? { score: 0, matchedBy: [] };
      existing.score += 1 / (RRF_K + row.rank);
      existing.matchedBy.push(name);
      fused.set(row.variantId, existing);
    }
  }

  return fused;
}

export interface SearchFilters {
  categoryId?: string;
  brandId?: string;
  maxPricePaise?: number;
  minPricePaise?: number;
  inStockOnly?: boolean;
}

/**
 * The retrieval entry point. Returns candidates ordered by fused rank —
 * deliberately *before* any LLM sees them, so the model re-ranks a shortlist
 * rather than being asked to search.
 */
export async function retrieveCandidates(
  tenantId: string,
  rawQuery: string,
  options: { limit?: number; filters?: SearchFilters } = {},
): Promise<RetrievedProduct[]> {
  const limit = options.limit ?? 40;
  const terms = await expandQuery(tenantId, rawQuery);
  const tsQuery = buildTsQuery(terms);

  // Trigram runs on the *raw* query, not the expanded one: fuzzy matching a
  // synonym-stuffed string against a product name scores worse than matching
  // what the user actually typed.
  const [lexical, trigram, vector] = await Promise.all([
    lexicalSearch(tenantId, tsQuery, limit).catch(() => []),
    trigramSearch(tenantId, rawQuery, limit).catch(() => []),
    // Semantic search embeds the original phrasing — that is the whole point of
    // it, and an expanded bag of words embeds worse than a natural sentence.
    vectorSearch(tenantId, rawQuery, limit),
  ]);

  const fused = fuse([
    { name: "lexical", rows: lexical },
    { name: "trigram", rows: trigram },
    { name: "semantic", rows: vector },
  ]);

  if (fused.size === 0) return [];

  const ordered = [...fused.entries()]
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, limit);

  const rows = await hydrate(
    tenantId,
    ordered.map(([variantId]) => variantId),
    options.filters,
  );

  // Re-apply fused order: the hydrate query returns rows in database order.
  const byId = new Map(rows.map((r) => [r.variantId, r]));
  return ordered
    .map(([variantId, meta]) => {
      const row = byId.get(variantId);
      if (!row) return null;
      return { ...row, score: meta.score, matchedBy: meta.matchedBy };
    })
    .filter((r): r is RetrievedProduct => r !== null);
}

async function hydrate(
  tenantId: string,
  variantIds: string[],
  filters?: SearchFilters,
): Promise<Omit<RetrievedProduct, "score" | "matchedBy">[]> {
  if (variantIds.length === 0) return [];

  const variants = await prisma.productVariant.findMany({
    where: {
      id: { in: variantIds },
      tenantId,
      deletedAt: null,
      isActive: true,
      ...(filters?.minPricePaise !== undefined || filters?.maxPricePaise !== undefined
        ? {
            sellingPrice: {
              ...(filters.minPricePaise !== undefined ? { gte: filters.minPricePaise } : {}),
              ...(filters.maxPricePaise !== undefined ? { lte: filters.maxPricePaise } : {}),
            },
          }
        : {}),
      product: {
        ...(filters?.categoryId ? { categoryId: filters.categoryId } : {}),
        ...(filters?.brandId ? { brandId: filters.brandId } : {}),
      },
    },
    select: {
      id: true, sku: true, name: true, unit: true, sellingPrice: true, mrp: true,
      productId: true,
      product: {
        select: { name: true, brand: { select: { name: true } }, category: { select: { name: true } } },
      },
      stockItems: { select: { quantity: true, reserved: true } },
    },
  });

  return variants
    .map((v) => {
      const available = v.stockItems.reduce(
        (acc, s) => acc.plus(s.quantity.minus(s.reserved)),
        new Prisma.Decimal(0),
      );
      return {
        productId: v.productId,
        variantId: v.id,
        sku: v.sku,
        name: v.product.name,
        variantName: v.name,
        brand: v.product.brand?.name ?? null,
        category: v.product.category.name,
        unit: v.unit,
        sellingPrice: v.sellingPrice,
        mrp: v.mrp,
        available: available.toString(),
      };
    })
    .filter((r) => !filters?.inStockOnly || Number(r.available) > 0);
}

/* ── Embedding maintenance ──────────────────────────────────────────────── */

/**
 * Build the text that represents a product to the embedding model.
 *
 * Includes category and brand because a customer's mental query ("Asian Paints
 * exterior") mixes brand, category and use — and the embedding has to live in
 * the same space as that phrasing.
 */
export function embeddingSourceText(p: {
  name: string;
  shortDescription: string | null;
  category: string;
  brand: string | null;
  keywords: string[];
  variantNames: string[];
}): string {
  return [
    p.name,
    p.brand,
    p.category,
    p.shortDescription,
    p.variantNames.join(", "),
    p.keywords.join(", "),
  ]
    .filter(Boolean)
    .join(" · ");
}
