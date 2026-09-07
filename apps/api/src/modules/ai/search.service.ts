import { AiInteractionKind } from "@prisma/client";
// The SDK's structured-output and tool helpers are typed against zod v4, which
// zod 3.25+ ships as a subpath. Importing plain "zod" here gives a v3 type that
// the helpers reject.
import * as z from "zod/v4";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { AI_MODEL, DOMAIN_PREAMBLE, anthropic, assertNotRefused } from "./client";
import { retrieveCandidates, type RetrievedProduct, type SearchFilters } from "./retrieval.service";

/**
 * Natural-language product search.
 *
 * The division of labour matters:
 *
 *   Postgres retrieves.  Claude interprets and re-ranks.
 *
 * The model never "searches" — it is handed a shortlist of real SKUs and asked
 * which ones actually answer the question. That is what makes hallucinated
 * products structurally impossible: a SKU that is not in the candidate list
 * cannot appear in the output, because the output is a list of indices into it.
 */

/* ── Step 1: understand the query ───────────────────────────────────────── */

const queryUnderstandingSchema = z.object({
  searchTerms: z
    .string()
    .describe("The core product terms to search the catalogue for, normalised to trade English"),
  intent: z
    .enum(["product_search", "price_check", "availability_check", "advice", "unclear"])
    .describe("What the user is actually trying to do"),
  filters: z.object({
    maxPriceRupees: z.number().nullable().describe("Budget ceiling in rupees if stated"),
    minPriceRupees: z.number().nullable().describe("Budget floor in rupees if stated"),
    brand: z.string().nullable().describe("Brand name if the user named one"),
    inStockOnly: z.boolean().describe("True if the user asked only for available items"),
  }),
  quantity: z
    .number()
    .nullable()
    .describe("Quantity the user mentioned, if any, in the unit they used"),
  clarification: z
    .string()
    .nullable()
    .describe("If the request is too vague to search, a single short question to ask back"),
});

export type QueryUnderstanding = z.infer<typeof queryUnderstandingSchema>;

/**
 * Turn free text into structured search intent.
 *
 * Structured outputs rather than "reply in JSON": the schema is enforced by the
 * API, so there is no brittle parse step and no retry loop around malformed
 * JSON. Thinking is off here — this is a fast classification on the hot path of
 * every search, and adaptive thinking would add latency for no accuracy gain.
 */
export async function understandQuery(query: string): Promise<QueryUnderstanding> {
  const message = await anthropic().messages.parse({
    model: AI_MODEL,
    max_tokens: 1024,
    thinking: { type: "disabled" },
    output_config: { effort: "low", format: zodOutputFormat(queryUnderstandingSchema) },
    system: `${DOMAIN_PREAMBLE}

Extract structured search intent from the customer's message. Normalise trade slang into
English search terms a catalogue would contain. Only set "clarification" when the request
genuinely cannot be searched — a vague-but-searchable request should still produce terms.`,
    messages: [{ role: "user", content: query }],
  });

  assertNotRefused(message, "understandQuery");

  // parsed_output is null only if the model failed to satisfy the schema, which
  // structured outputs makes very unlikely — but null-checking beats a crash.
  return (
    message.parsed_output ?? {
      searchTerms: query,
      intent: "product_search" as const,
      filters: { maxPriceRupees: null, minPriceRupees: null, brand: null, inStockOnly: false },
      quantity: null,
      clarification: null,
    }
  );
}

/* ── Step 2: re-rank the shortlist ──────────────────────────────────────── */

const rerankSchema = z.object({
  results: z
    .array(
      z.object({
        index: z.number().describe("Zero-based index into the candidate list you were given"),
        relevance: z.number().describe("0 to 1, how well this answers the request"),
        reason: z.string().describe("One short clause explaining why it fits"),
      }),
    )
    .describe("Only genuinely relevant candidates, best first. Omit poor matches entirely."),
  summary: z
    .string()
    .describe("One sentence for the customer explaining what was found, or that nothing matched"),
});

/**
 * Ask Claude which of the retrieved candidates actually answer the question.
 *
 * The model returns **indices**, never product data. Even a badly behaved
 * response cannot invent a SKU or a price — the worst it can do is point at the
 * wrong real product, which is a ranking error rather than a fabrication.
 */
async function rerank(
  query: string,
  candidates: RetrievedProduct[],
): Promise<{ ranked: Array<RetrievedProduct & { relevance: number; reason: string }>; summary: string }> {
  if (candidates.length === 0) {
    return { ranked: [], summary: "Nothing in the catalogue matches that yet." };
  }

  const catalogue = candidates
    .map(
      (c, i) =>
        `[${i}] ${c.name} — ${c.variantName} | brand: ${c.brand ?? "unbranded"} | category: ${c.category} | ₹${(c.sellingPrice / 100).toFixed(2)} per ${c.unit.toLowerCase()} | available: ${c.available} | sku: ${c.sku}`,
    )
    .join("\n");

  const message = await anthropic().messages.parse({
    model: AI_MODEL,
    max_tokens: 2048,
    thinking: { type: "adaptive" },
    output_config: { effort: "medium", format: zodOutputFormat(rerankSchema) },
    system: `${DOMAIN_PREAMBLE}

You are re-ranking catalogue candidates that a search engine already retrieved.
Decide which genuinely answer the customer's request and drop the rest — a short,
correct list is far more useful than a long, padded one. Consider fitness for the
stated job, not just word overlap: a customer asking for a kitchen sink connection
needs CPVC/PVC fittings of the right size, not a garden hose.`,
    messages: [
      {
        role: "user",
        content: `Customer asked: "${query}"\n\nCandidates:\n${catalogue}`,
      },
    ],
  });

  assertNotRefused(message, "rerank");
  const parsed = message.parsed_output;

  if (!parsed) {
    // Fall back to retrieval order rather than returning nothing.
    return {
      ranked: candidates.map((c) => ({ ...c, relevance: 0.5, reason: "" })),
      summary: `${candidates.length} possible matches.`,
    };
  }

  const ranked = parsed.results
    // Guard the index: the model could return an out-of-range value, and
    // `candidates[99]` would be undefined rather than an error.
    .filter((r) => r.index >= 0 && r.index < candidates.length)
    .map((r) => ({ ...candidates[r.index]!, relevance: r.relevance, reason: r.reason }));

  return { ranked, summary: parsed.summary };
}

/* ── Public API ─────────────────────────────────────────────────────────── */

export interface AiSearchResult {
  query: string;
  interpreted: QueryUnderstanding;
  summary: string;
  clarification: string | null;
  results: Array<RetrievedProduct & { relevance: number; reason: string }>;
  degraded: boolean;
}

export async function aiSearch(input: {
  tenantId: string;
  query: string;
  membershipId?: string;
  sessionId?: string;
}): Promise<AiSearchResult> {
  const startedAt = Date.now();
  const interpreted = await understandQuery(input.query);

  if (interpreted.clarification && interpreted.intent === "unclear") {
    await logInteraction({
      tenantId: input.tenantId,
      membershipId: input.membershipId,
      sessionId: input.sessionId,
      kind: AiInteractionKind.SEMANTIC_SEARCH,
      input: input.query,
      output: { clarification: interpreted.clarification },
      latencyMs: Date.now() - startedAt,
    });

    return {
      query: input.query,
      interpreted,
      summary: interpreted.clarification,
      clarification: interpreted.clarification,
      results: [],
      degraded: false,
    };
  }

  const filters = await resolveFilters(input.tenantId, interpreted);
  const candidates = await retrieveCandidates(input.tenantId, interpreted.searchTerms, {
    limit: 40,
    filters,
  });

  const { ranked, summary } = await rerank(input.query, candidates);

  // Every zero-result search is a catalogue gap worth knowing about.
  await prisma.searchQueryLog.create({
    data: {
      tenantId: input.tenantId,
      membershipId: input.membershipId ?? null,
      sessionId: input.sessionId ?? null,
      query: input.query,
      normalizedQuery: interpreted.searchTerms.toLowerCase(),
      resultCount: ranked.length,
      isAiSearch: true,
      durationMs: Date.now() - startedAt,
    },
  }).catch((err) => logger.warn({ err }, "failed to log search query"));

  await logInteraction({
    tenantId: input.tenantId,
    membershipId: input.membershipId,
    sessionId: input.sessionId,
    kind: AiInteractionKind.SEMANTIC_SEARCH,
    input: input.query,
    output: { resultCount: ranked.length, summary },
    latencyMs: Date.now() - startedAt,
  });

  return {
    query: input.query,
    interpreted,
    summary,
    clarification: null,
    results: ranked,
    // Surfaced to the client so the UI can say "showing keyword results" rather
    // than silently giving worse answers when embeddings are unavailable.
    degraded: candidates.every((c) => !c.matchedBy.includes("semantic")),
  };
}

/** Map the model's loose filter names onto real catalogue ids. */
async function resolveFilters(
  tenantId: string,
  interpreted: QueryUnderstanding,
): Promise<SearchFilters> {
  const filters: SearchFilters = {
    inStockOnly: interpreted.filters.inStockOnly,
  };

  if (interpreted.filters.maxPriceRupees !== null) {
    filters.maxPricePaise = Math.round(interpreted.filters.maxPriceRupees * 100);
  }
  if (interpreted.filters.minPriceRupees !== null) {
    filters.minPricePaise = Math.round(interpreted.filters.minPriceRupees * 100);
  }

  if (interpreted.filters.brand) {
    const brand = await prisma.brand.findFirst({
      where: {
        tenantId,
        deletedAt: null,
        name: { equals: interpreted.filters.brand, mode: "insensitive" },
      },
      select: { id: true },
    });
    // A brand the shop does not stock is simply not a filter — narrowing to a
    // nonexistent id would return zero results and look like a broken search.
    if (brand) filters.brandId = brand.id;
  }

  return filters;
}

/* ── Interaction log ────────────────────────────────────────────────────── */

/**
 * One row per AI operation: the conversation store, the cost ledger for plan
 * credits, and the evaluation dataset, all at once. `wasAccepted` — did the
 * human take the AI's proposal? — is the quality metric that actually matters.
 */
export async function logInteraction(input: {
  tenantId: string;
  membershipId?: string;
  sessionId?: string;
  kind: AiInteractionKind;
  input?: string;
  inputImageUrl?: string;
  audioTranscript?: string;
  output?: unknown;
  toolCalls?: unknown;
  inputTokens?: number;
  outputTokens?: number;
  latencyMs?: number;
  errorMessage?: string;
}): Promise<string | null> {
  try {
    const row = await prisma.aiInteraction.create({
      data: {
        tenantId: input.tenantId,
        membershipId: input.membershipId ?? null,
        sessionId: input.sessionId ?? null,
        kind: input.kind,
        model: AI_MODEL,
        input: input.input ?? null,
        inputImageUrl: input.inputImageUrl ?? null,
        audioTranscript: input.audioTranscript ?? null,
        output: (input.output ?? undefined) as never,
        toolCalls: (input.toolCalls ?? undefined) as never,
        inputTokens: input.inputTokens ?? null,
        outputTokens: input.outputTokens ?? null,
        latencyMs: input.latencyMs ?? null,
        errorMessage: input.errorMessage ?? null,
      },
      select: { id: true },
    });
    return row.id;
  } catch (err) {
    // Telemetry must never break the feature it measures.
    logger.warn({ err }, "failed to record AI interaction");
    return null;
  }
}
