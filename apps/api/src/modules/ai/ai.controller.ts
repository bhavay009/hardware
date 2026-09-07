import type { Request, Response } from "express";
import { DocumentProcessingStatus, QuotationSourceType, QuotationStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { BadRequestError, NotFoundError, UnauthorizedError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { aiConfigured } from "./client";
import { aiSearch } from "./search.service";
import { runCatalogueChat, runOrderingAgent } from "./agent.service";
import {
  createQuotationFromMatches,
  extractDocument,
  matchLinesToCatalogue,
  searchByImage,
} from "./document.service";

function auth(req: Request) {
  if (!req.auth) throw new UnauthorizedError();
  return req.auth;
}

/**
 * Tenant for AI calls.
 *
 * Search and chat are available to anonymous storefront visitors, so the tenant
 * falls back to the resolved-store header. Anything that writes (quotations)
 * requires a real session.
 */
function tenantOf(req: Request): string {
  const tenantId = req.auth?.tenantId ?? (req.headers["x-tenant-id"] as string | undefined);
  if (!tenantId) throw new UnauthorizedError("Store could not be resolved");
  return tenantId;
}

export function assertAiEnabled(): void {
  if (!aiConfigured) {
    throw new BadRequestError("AI features are not enabled for this store", {
      reason: "AI_NOT_CONFIGURED",
    });
  }
}

/* ── Semantic search ────────────────────────────────────────────────────── */

export const aiSearchSchema = z.object({
  query: z.string().trim().min(2).max(500),
  sessionId: z.string().max(120).optional(),
});

export async function search(req: Request, res: Response): Promise<void> {
  assertAiEnabled();
  const body = req.body as z.infer<typeof aiSearchSchema>;
  res.json(
    await aiSearch({
      tenantId: tenantOf(req),
      query: body.query,
      membershipId: req.auth?.membershipId,
      sessionId: body.sessionId,
    }),
  );
}

/* ── Voice / conversational ordering ────────────────────────────────────── */

export const voiceOrderSchema = z.object({
  transcript: z.string().trim().min(2).max(2000),
  sessionId: z.string().max(120).optional(),
});

/**
 * Returns a **draft** cart. Nothing is written — the client renders the lines
 * for confirmation and the customer accepts them through the normal cart
 * endpoints. That boundary is the architectural rule, not a UI preference.
 */
export async function voiceOrder(req: Request, res: Response): Promise<void> {
  assertAiEnabled();
  const { membershipId, tenantId } = auth(req);
  const body = req.body as z.infer<typeof voiceOrderSchema>;

  res.json(
    await runOrderingAgent({
      tenantId,
      transcript: body.transcript,
      membershipId,
      sessionId: body.sessionId,
      source: "voice",
    }),
  );
}

/**
 * Accept a draft: writes the proposed lines into the real cart.
 *
 * Separate endpoint on purpose — the confirmation is an explicit human action
 * with its own audit trail, and `wasAccepted` on the interaction row is the
 * quality metric that tells us whether the agent is actually any good.
 */
export const acceptDraftSchema = z.object({
  interactionId: z.string().uuid().optional(),
  lines: z
    .array(
      z.object({
        variantId: z.string().uuid(),
        quantity: z.coerce.number().positive(),
      }),
    )
    .min(1)
    .max(100),
});

export async function acceptDraftCart(req: Request, res: Response): Promise<void> {
  const { tenantId, membershipId } = auth(req);
  const body = req.body as z.infer<typeof acceptDraftSchema>;

  const cart =
    (await prisma.cart.findFirst({ where: { tenantId, membershipId } })) ??
    (await prisma.cart.create({ data: { tenantId, membershipId, createdByAi: true } }));

  for (const line of body.lines) {
    const variant = await prisma.productVariant.findFirst({
      where: { id: line.variantId, tenantId, deletedAt: null, isActive: true },
      select: { id: true, sellingPrice: true },
    });
    // Silently skipping an unknown variant is wrong — the customer confirmed a
    // specific list and deserves to know if part of it could not be added.
    if (!variant) throw new NotFoundError(`Product variant ${line.variantId}`);

    await prisma.cartItem.upsert({
      where: { cartId_variantId: { cartId: cart.id, variantId: variant.id } },
      create: {
        cartId: cart.id,
        variantId: variant.id,
        quantity: line.quantity,
        priceAtAdd: variant.sellingPrice,
      },
      update: { quantity: line.quantity },
    });
  }

  if (body.interactionId) {
    await prisma.aiInteraction
      .updateMany({
        where: { id: body.interactionId, tenantId },
        data: { wasAccepted: true },
      })
      .catch(() => undefined);
  }

  res.status(201).json({ cartId: cart.id, added: body.lines.length });
}

/* ── Chatbot ────────────────────────────────────────────────────────────── */

export const chatSchema = z.object({
  message: z.string().trim().min(1).max(1000),
  sessionId: z.string().max(120).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(4000),
      }),
    )
    .max(20)
    .optional(),
});

export async function chat(req: Request, res: Response): Promise<void> {
  assertAiEnabled();
  const body = req.body as z.infer<typeof chatSchema>;

  res.json(
    await runCatalogueChat({
      tenantId: tenantOf(req),
      message: body.message,
      history: body.history,
      membershipId: req.auth?.membershipId,
      sessionId: body.sessionId,
    }),
  );
}

/* ── Image search ───────────────────────────────────────────────────────── */

export const imageSearchSchema = z.object({
  // Base64 rather than multipart: photos from a phone are ~1–3 MB and this
  // keeps the client a single JSON fetch. The route's own body limit caps it.
  imageBase64: z.string().min(100).max(12_000_000),
  mediaType: z.enum(["image/jpeg", "image/png", "image/webp", "image/gif"]),
  sessionId: z.string().max(120).optional(),
});

export async function imageSearch(req: Request, res: Response): Promise<void> {
  assertAiEnabled();
  const body = req.body as z.infer<typeof imageSearchSchema>;

  // Strip a data-URL prefix if the client sent one — a very easy mistake to make
  // and an unhelpful failure if we don't.
  const base64 = body.imageBase64.replace(/^data:[^;]+;base64,/, "");

  res.json(
    await searchByImage({
      tenantId: tenantOf(req),
      imageBase64: base64,
      mediaType: body.mediaType,
      membershipId: req.auth?.membershipId,
      sessionId: body.sessionId,
    }),
  );
}

/* ── BOQ / document quotation ───────────────────────────────────────────── */

const ACCEPTED_MIME = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "text/csv",
  "text/plain",
]);

/**
 * Upload → extract → match → draft quotation, in one request.
 *
 * The body is the raw file (`express.raw` on this route), with the filename in
 * a header. Simpler than multipart for a single-file endpoint and avoids adding
 * a parser dependency for one route.
 *
 * This is the slowest endpoint in the system by a wide margin — a 200-line
 * tender is a genuinely hard extraction — so the route gets its own timeout and
 * the client shows staged progress.
 */
export async function uploadBoq(req: Request, res: Response): Promise<void> {
  assertAiEnabled();
  const { tenantId, membershipId } = auth(req);

  const buffer = req.body as Buffer;
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new BadRequestError("No file received");
  }

  const mimeType = req.get("content-type")?.split(";")[0]?.trim() ?? "application/octet-stream";
  const fileName = sanitiseFileName(req.get("x-file-name") ?? "upload");

  if (!ACCEPTED_MIME.has(mimeType)) {
    throw new BadRequestError(
      "Upload a PDF, Excel or CSV file. Images of documents are not supported here — use image search instead.",
      { received: mimeType },
    );
  }

  const upload = await prisma.documentUpload.create({
    data: {
      tenantId,
      uploadedByMembershipId: membershipId,
      fileName,
      // Cloudinary storage is a Phase 8 concern; the extracted JSON is what we
      // actually need, and it is persisted on the row.
      fileUrl: "",
      mimeType,
      sizeBytes: buffer.length,
      sourceType: mimeTypeToSource(mimeType),
      status: DocumentProcessingStatus.UPLOADED,
    },
  });

  try {
    const extracted = await extractDocument({
      tenantId,
      documentUploadId: upload.id,
      fileBuffer: buffer,
      fileName,
      mimeType,
      membershipId,
    });

    if (extracted.lines.length === 0) {
      res.json({
        documentUploadId: upload.id,
        extracted,
        matches: [],
        quotation: null,
        message: "No material line items were found in this document.",
      });
      return;
    }

    await prisma.documentUpload.update({
      where: { id: upload.id },
      data: { status: DocumentProcessingStatus.MATCHING },
    });

    const matches = await matchLinesToCatalogue(tenantId, extracted);

    const quotation = await createQuotationFromMatches({
      tenantId,
      documentUploadId: upload.id,
      matches,
      extracted,
      membershipId,
    });

    res.status(201).json({
      documentUploadId: upload.id,
      extracted: { documentType: extracted.documentType, projectName: extracted.projectName, notes: extracted.notes },
      matches,
      quotation: {
        id: quotation.id,
        quotationNumber: quotation.quotationNumber,
        status: quotation.status,
        subtotal: quotation.subtotal,
        taxAmount: quotation.taxAmount,
        totalAmount: quotation.totalAmount,
        itemCount: quotation.items.length,
      },
      needsReview: matches.filter((m) => m.needsReview).length,
    });
  } catch (err) {
    logger.error({ err, tenantId, uploadId: upload.id }, "BOQ processing failed");
    throw err;
  }
}

/**
 * Confirm a reviewed quotation line.
 *
 * A quotation stays `AI_REVIEW_PENDING` until every line is confirmed — that is
 * the gate that stops an unreviewed AI match reaching a customer.
 */
export const confirmLineSchema = z.object({
  variantId: z.string().uuid().nullable(),
  quantity: z.coerce.number().positive().optional(),
  unitPrice: z.number().int().nonnegative().optional(),
});

export const quotationLineParamsSchema = z.object({
  id: z.string().uuid(),
  lineId: z.string().uuid(),
});

export async function confirmQuotationLine(req: Request, res: Response): Promise<void> {
  const { tenantId } = auth(req);
  const { id, lineId } = req.params as z.infer<typeof quotationLineParamsSchema>;
  const body = req.body as z.infer<typeof confirmLineSchema>;

  const quotation = await prisma.quotation.findFirst({
    where: { id, tenantId },
    select: { id: true, status: true },
  });
  if (!quotation) throw new NotFoundError("Quotation");

  await prisma.quotationItem.update({
    where: { id: lineId },
    data: {
      isConfirmed: true,
      ...(body.variantId !== undefined ? { variantId: body.variantId } : {}),
      ...(body.quantity !== undefined ? { quantity: body.quantity } : {}),
      ...(body.unitPrice !== undefined ? { unitPrice: body.unitPrice } : {}),
    },
  });

  const remaining = await prisma.quotationItem.count({
    where: { quotationId: id, isConfirmed: false },
  });

  if (remaining === 0 && quotation.status === QuotationStatus.AI_REVIEW_PENDING) {
    await prisma.quotation.update({
      where: { id },
      data: { status: QuotationStatus.DRAFT },
    });
  }

  res.json({ confirmed: true, remainingUnconfirmed: remaining });
}

export const quotationParamsSchema = z.object({ id: z.string().uuid() });

export async function getQuotation(req: Request, res: Response): Promise<void> {
  const { tenantId } = auth(req);
  const { id } = req.params as z.infer<typeof quotationParamsSchema>;

  const quotation = await prisma.quotation.findFirst({
    where: { id, tenantId },
    include: {
      items: { orderBy: { sortOrder: "asc" } },
      documentUpload: { select: { fileName: true, sourceType: true, status: true } },
    },
  });
  if (!quotation) throw new NotFoundError("Quotation");

  res.json(quotation);
}

export async function listQuotations(req: Request, res: Response): Promise<void> {
  const { tenantId } = auth(req);
  const data = await prisma.quotation.findMany({
    where: { tenantId },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true, quotationNumber: true, status: true, projectName: true,
      leadName: true, totalAmount: true, createdAt: true, sourceType: true,
      _count: { select: { items: true } },
    },
  });
  res.json({ data });
}

/* ── Helpers ────────────────────────────────────────────────────────────── */

function mimeTypeToSource(mimeType: string): QuotationSourceType {
  if (mimeType === "application/pdf") return QuotationSourceType.PDF;
  if (mimeType.includes("spreadsheet") || mimeType.includes("excel") || mimeType === "text/csv") {
    return QuotationSourceType.EXCEL;
  }
  return QuotationSourceType.BOQ;
}

/** Filenames arrive from a client and end up in logs and the database. */
function sanitiseFileName(raw: string): string {
  return raw.replace(/[^\w.\-\s]/g, "").slice(0, 200) || "upload";
}
