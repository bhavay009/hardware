import {
  AiInteractionKind,
  DocumentProcessingStatus,
  Prisma,
  QuotationSourceType,
  QuotationStatus,
  UnitOfMeasure,
} from "@prisma/client";
// The SDK's structured-output and tool helpers are typed against zod v4, which
// zod 3.25+ ships as a subpath. Importing plain "zod" here gives a v3 type that
// the helpers reject.
import * as z from "zod/v4";
import { toFile } from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { prisma, withTenantTransaction } from "@/lib/prisma";
import { BadRequestError, NotFoundError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { multiplyPaise, percentOf } from "@/lib/money";
import { nextDocumentNumber } from "@/modules/invoice/number-sequence.service";
import { AI_MODEL, DOMAIN_PREAMBLE, anthropic, assertNotRefused } from "./client";
import { retrieveCandidates } from "./retrieval.service";
import { logInteraction } from "./search.service";

/**
 * BOQ / tender / quotation intake — the sharpest edge of the product.
 *
 * A contractor uploads a 200-line bill of quantities and gets a priced
 * quotation in under a minute instead of an afternoon.
 *
 * The pipeline is deliberately three separate stages, not one prompt:
 *
 *   1. **Extract** — Claude reads the document and returns line items with
 *      structured outputs. It is told nothing about our catalogue, so it cannot
 *      bend the document to fit what we stock.
 *   2. **Match** — each extracted line runs through the same hybrid retrieval
 *      the search uses, then a scoring pass assigns a confidence.
 *   3. **Review** — anything below the confidence threshold is flagged. A human
 *      confirms before the quotation can be sent.
 *
 * Stage 1 and 2 being independent is what stops the classic failure where the
 * model "finds" a match by quietly rewriting the requirement.
 */

const CONFIDENCE_THRESHOLD = 0.75;

/* ── Stage 1: extraction ────────────────────────────────────────────────── */

const extractedLineSchema = z.object({
  description: z.string().describe("The item description exactly as written in the document"),
  quantity: z.number().describe("Quantity as a number. If absent, use 1"),
  unit: z
    .string()
    .describe("Unit as written, e.g. 'bags', 'nos', 'kg', 'rmt', 'sqft', 'cum'. Empty if absent"),
  specification: z
    .string()
    .nullable()
    .describe("Grade, size, brand or standard mentioned, e.g. 'Fe500D 12mm' or 'OPC 53'"),
  rate: z.number().nullable().describe("Quoted rate per unit in rupees, if the document states one"),
  sectionHeading: z
    .string()
    .nullable()
    .describe("The section this line sits under, e.g. 'Civil works' or 'Plumbing'"),
});

const extractionSchema = z.object({
  documentType: z
    .enum(["boq", "tender", "quotation_request", "purchase_order", "invoice", "other"])
    .describe("What kind of document this is"),
  projectName: z.string().nullable().describe("Project or site name if stated"),
  clientName: z.string().nullable().describe("The issuing company or person if stated"),
  lines: z.array(extractedLineSchema).describe("Every material line item found, in document order"),
  notes: z
    .string()
    .nullable()
    .describe("Anything about the document a human reviewer should know — illegible sections, ambiguity"),
});

export type ExtractedDocument = z.infer<typeof extractionSchema>;

/**
 * Upload the document to the Files API and extract its line items.
 *
 * The Files API is used rather than inlining base64 because a tender PDF can be
 * tens of megabytes, and the same file is referenced again if extraction is
 * re-run after a matcher change — re-uploading would be wasteful and slow.
 *
 * Adaptive thinking at high effort: a real BOQ has merged cells, continuation
 * rows, section subtotals that must not become line items, and quantities in
 * five different unit conventions. This is exactly the work worth thinking about.
 */
export async function extractDocument(input: {
  tenantId: string;
  documentUploadId: string;
  fileBuffer: Buffer;
  fileName: string;
  mimeType: string;
  membershipId?: string;
}): Promise<ExtractedDocument> {
  const startedAt = Date.now();

  await prisma.documentUpload.update({
    where: { id: input.documentUploadId },
    data: { status: DocumentProcessingStatus.EXTRACTING },
  });

  try {
    const client = anthropic();

    const uploaded = await client.beta.files.upload({
      file: await toFile(input.fileBuffer, input.fileName, { type: input.mimeType }),
      betas: ["files-api-2025-04-14"],
    });

    const message = await client.beta.messages.parse({
        betas: ["files-api-2025-04-14"],
        model: AI_MODEL,
        max_tokens: 16000,
        thinking: { type: "adaptive" },
        output_config: { effort: "high", format: zodOutputFormat(extractionSchema) },
        system: `${DOMAIN_PREAMBLE}

You are reading a construction document to extract its material line items.

Extract every row that represents a material or product to be supplied. Be literal:
copy descriptions as written rather than normalising them — a human will review the
matches, and the original wording is the evidence they need.

Do NOT extract:
- Section headings, subtotals, grand totals, or page headers/footers
- Pure labour or service lines with no material component
- Terms, conditions, or preamble text

Handle carefully:
- A description continued across two rows is ONE line item
- Quantities may use Indian conventions: rmt (running metre), sqm, cum, nos, bags, qtl
- If a quantity is missing, use 1 and mention it in notes
- Never invent a quantity or rate that is not in the document`,
        messages: [
          {
            role: "user",
            content: [
              { type: "document", source: { type: "file", file_id: uploaded.id } },
              {
                type: "text",
                text: "Extract every material line item from this document.",
              },
            ],
          },
        ],
    });

    assertNotRefused(message, "extractDocument");

    const parsed = message.parsed_output;
    if (!parsed) throw new BadRequestError("Could not read line items from this document");

    await prisma.documentUpload.update({
      where: { id: input.documentUploadId },
      data: {
        status: DocumentProcessingStatus.EXTRACTED,
        extractedData: parsed as unknown as Prisma.InputJsonValue,
        extractionModel: AI_MODEL,
        tokensUsed: message.usage.input_tokens + message.usage.output_tokens,
        processedAt: new Date(),
      },
    });

    await logInteraction({
      tenantId: input.tenantId,
      membershipId: input.membershipId,
      kind: AiInteractionKind.DOCUMENT_QUOTE,
      input: input.fileName,
      output: { documentType: parsed.documentType, lineCount: parsed.lines.length },
      inputTokens: message.usage.input_tokens,
      outputTokens: message.usage.output_tokens,
      latencyMs: Date.now() - startedAt,
    });

    // The uploaded file is no longer needed — the structured extraction is
    // stored, and leaving files behind burns the org's storage quota.
    await client.beta.files
      .delete(uploaded.id, { betas: ["files-api-2025-04-14"] })
      .catch(() => undefined);

    return parsed;
  } catch (err) {
    await prisma.documentUpload.update({
      where: { id: input.documentUploadId },
      data: {
        status: DocumentProcessingStatus.FAILED,
        errorMessage: err instanceof Error ? err.message : String(err),
      },
    });
    throw err;
  }
}

/* ── Stage 2: match extracted lines to catalogue SKUs ───────────────────── */

const matchSchema = z.object({
  matches: z.array(
    z.object({
      lineIndex: z.number().describe("Zero-based index of the document line"),
      candidateIndex: z
        .number()
        .describe("Zero-based index into that line's candidate list, or -1 for no acceptable match"),
      confidence: z.number().describe("0 to 1. Below 0.75 the line is flagged for human review"),
      reason: z.string().describe("One clause: why this SKU does or does not satisfy the line"),
    }),
  ),
});

export interface MatchedLine {
  lineIndex: number;
  description: string;
  specification: string | null;
  quantity: number;
  unit: string;
  variantId: string | null;
  sku: string | null;
  matchedName: string | null;
  unitPrice: number | null;
  taxPercent: number;
  confidence: number;
  reason: string;
  needsReview: boolean;
}

export async function matchLinesToCatalogue(
  tenantId: string,
  extracted: ExtractedDocument,
): Promise<MatchedLine[]> {
  // Retrieve candidates for every line first — cheap, parallel, and it means
  // the model sees the same shortlist a human reviewer would.
  const candidateSets = await Promise.all(
    extracted.lines.map((line) =>
      retrieveCandidates(
        tenantId,
        [line.description, line.specification].filter(Boolean).join(" "),
        { limit: 5 },
      ),
    ),
  );

  const prompt = extracted.lines
    .map((line, i) => {
      const candidates = candidateSets[i] ?? [];
      const listing =
        candidates.length === 0
          ? "  (no catalogue candidates found)"
          : candidates
              .map(
                (c, j) =>
                  `  [${j}] ${c.name} — ${c.variantName} | ${c.brand ?? "unbranded"} | ₹${(c.sellingPrice / 100).toFixed(2)}/${c.unit.toLowerCase()} | sku=${c.sku}`,
              )
              .join("\n");
      return `LINE ${i}: "${line.description}"${line.specification ? ` [spec: ${line.specification}]` : ""} — qty ${line.quantity} ${line.unit}\n${listing}`;
    })
    .join("\n\n");

  const message = await anthropic().messages.parse({
    model: AI_MODEL,
    max_tokens: 8192,
    thinking: { type: "adaptive" },
    output_config: { effort: "high", format: zodOutputFormat(matchSchema) },
    system: `${DOMAIN_PREAMBLE}

Match each document line to a catalogue SKU, or decline to match it.

Be conservative. A wrong match becomes a wrong quotation, which becomes a wrong delivery
to a construction site. Declining is cheap; a human reviews every flagged line.

Use candidateIndex -1 when nothing fits. Reserve confidence above 0.9 for cases where the
grade, size and material all agree. If the document says Fe500D 12mm and the candidate is
Fe500 12mm, that is a different product — low confidence, and say why.`,
    messages: [{ role: "user", content: prompt }],
  });

  assertNotRefused(message, "matchLines");
  const parsed = message.parsed_output;

  return extracted.lines.map((line, i) => {
    const match = parsed?.matches.find((m) => m.lineIndex === i);
    const candidates = candidateSets[i] ?? [];
    const candidate =
      match && match.candidateIndex >= 0 && match.candidateIndex < candidates.length
        ? candidates[match.candidateIndex]
        : undefined;

    const confidence = candidate ? (match?.confidence ?? 0) : 0;

    return {
      lineIndex: i,
      description: line.description,
      specification: line.specification,
      quantity: line.quantity,
      unit: line.unit,
      variantId: candidate?.variantId ?? null,
      sku: candidate?.sku ?? null,
      matchedName: candidate ? `${candidate.name} — ${candidate.variantName}` : null,
      unitPrice: candidate?.sellingPrice ?? null,
      taxPercent: 18,
      confidence,
      reason: match?.reason ?? "No catalogue candidate found",
      needsReview: !candidate || confidence < CONFIDENCE_THRESHOLD,
    };
  });
}

/* ── Stage 3: draft quotation ───────────────────────────────────────────── */

/**
 * Create a DRAFT quotation from matched lines.
 *
 * Status is `AI_REVIEW_PENDING` whenever any line needs review — the quotation
 * physically cannot be sent until a human has resolved every flagged line. That
 * gate is the whole reason this feature is safe to ship.
 */
export async function createQuotationFromMatches(input: {
  tenantId: string;
  documentUploadId: string;
  matches: MatchedLine[];
  extracted: ExtractedDocument;
  membershipId?: string;
  leadName?: string;
  leadPhone?: string;
}) {
  return withTenantTransaction(input.tenantId, async (tx) => {
    const quotationNumber = await nextDocumentNumber(tx, input.tenantId, "QUOTATION");

    let subtotal = 0;
    let taxAmount = 0;

    const items = input.matches.map((m, i) => {
      const unitPrice = m.unitPrice ?? 0;
      const lineSubtotal = multiplyPaise(unitPrice, new Prisma.Decimal(m.quantity));
      const lineTax = percentOf(lineSubtotal, m.taxPercent);
      subtotal += lineSubtotal;
      taxAmount += lineTax;

      return {
        variantId: m.variantId,
        sourceDescription: m.description,
        description: m.matchedName ?? m.description,
        quantity: new Prisma.Decimal(m.quantity),
        unit: normaliseUnit(m.unit),
        unitPrice,
        taxPercent: new Prisma.Decimal(m.taxPercent),
        taxAmount: lineTax,
        totalAmount: lineSubtotal + lineTax,
        matchConfidence: new Prisma.Decimal(m.confidence.toFixed(4)),
        isAiMatched: m.variantId !== null,
        isConfirmed: false,
        sortOrder: i,
      };
    });

    const needsReview = input.matches.some((m) => m.needsReview);

    const quotation = await tx.quotation.create({
      data: {
        tenantId: input.tenantId,
        quotationNumber,
        membershipId: input.membershipId ?? null,
        leadName: input.leadName ?? input.extracted.clientName ?? null,
        leadPhone: input.leadPhone ?? null,
        status: needsReview ? QuotationStatus.AI_REVIEW_PENDING : QuotationStatus.DRAFT,
        sourceType: QuotationSourceType.BOQ,
        documentUploadId: input.documentUploadId,
        projectName: input.extracted.projectName ?? null,
        subtotal,
        taxableAmount: subtotal,
        taxAmount,
        totalAmount: subtotal + taxAmount,
        notes: input.extracted.notes ?? null,
        createdByMembershipId: input.membershipId ?? null,
        items: { create: items },
      },
      include: { items: { orderBy: { sortOrder: "asc" } } },
    });

    await tx.documentUpload.update({
      where: { id: input.documentUploadId },
      data: {
        status: needsReview
          ? DocumentProcessingStatus.NEEDS_REVIEW
          : DocumentProcessingStatus.COMPLETED,
      },
    });

    return quotation;
  });
}

/** Map the document's unit wording onto our enum; default to PIECE. */
export function normaliseUnit(raw: string): UnitOfMeasure {
  const u = raw.toLowerCase().trim();
  const map: Record<string, UnitOfMeasure> = {
    bag: UnitOfMeasure.BAG, bags: UnitOfMeasure.BAG, bori: UnitOfMeasure.BAG,
    kg: UnitOfMeasure.KG, kgs: UnitOfMeasure.KG,
    qtl: UnitOfMeasure.QUINTAL, quintal: UnitOfMeasure.QUINTAL,
    mt: UnitOfMeasure.TONNE, tonne: UnitOfMeasure.TONNE, ton: UnitOfMeasure.TONNE,
    m: UnitOfMeasure.METER, mtr: UnitOfMeasure.METER, rmt: UnitOfMeasure.RUNNING_FOOT,
    ft: UnitOfMeasure.FOOT, rft: UnitOfMeasure.RUNNING_FOOT,
    sqft: UnitOfMeasure.SQUARE_FOOT, sft: UnitOfMeasure.SQUARE_FOOT,
    sqm: UnitOfMeasure.SQUARE_METER,
    ltr: UnitOfMeasure.LITRE, litre: UnitOfMeasure.LITRE, l: UnitOfMeasure.LITRE,
    nos: UnitOfMeasure.PIECE, no: UnitOfMeasure.PIECE, pc: UnitOfMeasure.PIECE,
    pcs: UnitOfMeasure.PIECE, each: UnitOfMeasure.PIECE,
    bundle: UnitOfMeasure.BUNDLE, roll: UnitOfMeasure.ROLL, set: UnitOfMeasure.SET,
    sheet: UnitOfMeasure.SHEET, coil: UnitOfMeasure.COIL,
  };
  return map[u] ?? UnitOfMeasure.PIECE;
}

/* ── Image search ───────────────────────────────────────────────────────── */

const imageAttributesSchema = z.object({
  productType: z.string().describe("What the item is, in trade English, e.g. 'CPVC elbow fitting'"),
  category: z.string().describe("Best-guess catalogue category, e.g. 'Plumbing' or 'Fasteners'"),
  material: z.string().nullable().describe("Material if visible, e.g. 'brass', 'CPVC', 'galvanised steel'"),
  brand: z.string().nullable().describe("Brand if legible on the item or packaging"),
  size: z.string().nullable().describe("Size or dimension if visible or inferable, e.g. '1 inch'"),
  distinguishingFeatures: z.array(z.string()).describe("Features that would narrow a catalogue search"),
  searchQuery: z.string().describe("The single best catalogue search phrase for this item"),
  confidence: z.number().describe("0 to 1 — how confident you are about the identification"),
});

/**
 * Identify a product from a photo, then search the catalogue for it.
 *
 * Vision extracts *attributes*, and the attributes drive the same text
 * retrieval everything else uses. That is deliberate: it means image search
 * needs no separate image-embedding index to ship, and it reuses the synonym
 * dictionary and typo tolerance already built.
 */
export async function searchByImage(input: {
  tenantId: string;
  imageBase64: string;
  mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif";
  membershipId?: string;
  sessionId?: string;
}) {
  const startedAt = Date.now();

  const message = await anthropic().messages.parse({
    model: AI_MODEL,
    max_tokens: 2048,
    thinking: { type: "adaptive" },
    output_config: { effort: "medium", format: zodOutputFormat(imageAttributesSchema) },
    system: `${DOMAIN_PREAMBLE}

Identify the hardware or construction item in this photograph so it can be found in a
catalogue. Read any visible branding, markings or size stamps. If the photo is unclear or
shows something that is not a hardware item, say so through a low confidence score and a
generic searchQuery — do not guess a specific SKU.`,
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: input.mediaType, data: input.imageBase64 } },
          { type: "text", text: "What is this item? Identify it for a catalogue search." },
        ],
      },
    ],
  });

  assertNotRefused(message, "searchByImage");

  const attributes = message.parsed_output;
  if (!attributes) throw new BadRequestError("Could not identify anything in that image");

  const results = await retrieveCandidates(input.tenantId, attributes.searchQuery, { limit: 12 });

  await logInteraction({
    tenantId: input.tenantId,
    membershipId: input.membershipId,
    sessionId: input.sessionId,
    kind: AiInteractionKind.IMAGE_SEARCH,
    input: attributes.searchQuery,
    output: { attributes, resultCount: results.length },
    inputTokens: message.usage.input_tokens,
    outputTokens: message.usage.output_tokens,
    latencyMs: Date.now() - startedAt,
  });

  return { attributes, results };
}

/* ── Embedding backfill ─────────────────────────────────────────────────── */

/**
 * Generate or refresh product embeddings.
 *
 * `sourceHash` lets a re-run skip products whose text has not changed, so this
 * is safe to schedule nightly without re-paying for the whole catalogue.
 */
export async function backfillEmbeddings(tenantId: string, limit = 100): Promise<number> {
  const { embed, embeddingSourceText } = await import("./retrieval.service");

  const products = await prisma.product.findMany({
    where: { tenantId, deletedAt: null, status: "ACTIVE" },
    take: limit,
    select: {
      id: true, name: true, shortDescription: true, searchKeywords: true,
      brand: { select: { name: true } },
      category: { select: { name: true } },
      variants: { where: { isActive: true }, select: { name: true } },
      embedding: { select: { sourceHash: true } },
    },
  });

  let updated = 0;

  for (const p of products) {
    const sourceText = embeddingSourceText({
      name: p.name,
      shortDescription: p.shortDescription,
      category: p.category.name,
      brand: p.brand?.name ?? null,
      keywords: p.searchKeywords,
      variantNames: p.variants.map((v) => v.name),
    });

    const hash = await sha256(sourceText);
    if (p.embedding?.sourceHash === hash) continue;

    const vector = await embed(sourceText);
    if (!vector) {
      logger.info("embedding provider unavailable — backfill stopped");
      break;
    }

    // Prisma cannot express the `vector` type, so the write is raw SQL.
    await prisma.$executeRawUnsafe(
      `INSERT INTO product_embeddings (id, "productId", embedding, model, "sourceText", "sourceHash", "createdAt", "updatedAt")
       VALUES (gen_random_uuid(), $1::uuid, $2::vector, $3, $4, $5, NOW(), NOW())
       ON CONFLICT ("productId") DO UPDATE
         SET embedding = EXCLUDED.embedding,
             "sourceText" = EXCLUDED."sourceText",
             "sourceHash" = EXCLUDED."sourceHash",
             "updatedAt" = NOW()`,
      p.id,
      `[${vector.join(",")}]`,
      AI_MODEL,
      sourceText,
      hash,
    );
    updated += 1;
  }

  return updated;
}

async function sha256(text: string): Promise<string> {
  const { createHash } = await import("node:crypto");
  return createHash("sha256").update(text).digest("hex");
}

export async function getDocumentUpload(tenantId: string, id: string) {
  const doc = await prisma.documentUpload.findFirst({ where: { id, tenantId } });
  if (!doc) throw new NotFoundError("Document");
  return doc;
}
