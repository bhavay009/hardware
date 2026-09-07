import type { Request, Response } from "express";
import { Prisma, QuotationSourceType, QuotationStatus } from "@prisma/client";
import { z } from "zod";
import { withTenantTransaction } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant";
import { nextDocumentNumber } from "@/modules/invoice/number-sequence.service";
import { normaliseUnit } from "@/modules/ai/document.service";

/**
 * Customer-facing quote request — the storefront's "get a quote" / bulk
 * enquiry form.
 *
 * Anonymous by design: this storefront's customers do not have accounts.
 * Mirrors `createQuotationFromMatches` (see document.service.ts) but skips
 * the AI matching stage entirely — there is nothing to review yet, because
 * every line is unpriced. It lands as a plain DRAFT quotation for staff to
 * price through the existing quotation review flow.
 */

const digitsOnly = (s: string) => s.replace(/\D/g, "");

// Customers type phone numbers every which way ("+91 98268 35746",
// "091-98268-35746", "9826835746") — strip a leading country/trunk prefix
// down to the bare 10-digit mobile number rather than rejecting anything
// that isn't already exactly 10 digits.
const toMobile10 = (s: string) => {
  const digits = digitsOnly(s);
  if (digits.length === 10) return digits;
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return digits;
};

const PINCODE_RE = /^[1-9][0-9]{5}$/;

export const createQuoteRequestSchema = z.object({
  leadName: z.string().trim().min(1).max(120),
  leadPhone: z
    .string()
    .trim()
    .transform(toMobile10)
    .refine((v) => v.length === 10, "Enter a 10-digit mobile number"),
  leadEmail: z.string().trim().email().optional(),
  siteAddress: z.string().trim().min(1).max(1000),
  pincode: z.string().trim().regex(PINCODE_RE, "Enter a valid 6-digit pincode").optional(),
  company: z.string().trim().max(120).optional(),
  isBulkEnquiry: z.boolean().default(false),
  notes: z.string().trim().max(2000).optional(),
  items: z
    .array(
      z.object({
        variantId: z.string().uuid().optional(),
        description: z.string().trim().min(1).max(200),
        quantity: z.number().positive(),
        unit: z.string().trim().max(40).optional(),
      }),
    )
    .min(0)
    .max(100)
    .default([]),
});

export async function createQuoteRequest(req: Request, res: Response): Promise<void> {
  const tenantId = requireTenant(req);
  const input = req.body as z.infer<typeof createQuoteRequestSchema>;

  // Pincode isn't a separate column on Quotation — fold it into the
  // human-readable site address so staff see the full delivery location in
  // whatever view renders the quotation.
  const siteAddress = input.pincode
    ? `${input.siteAddress} - ${input.pincode}`
    : input.siteAddress;

  const quotation = await withTenantTransaction(tenantId, async (tx) => {
    const quotationNumber = await nextDocumentNumber(tx, tenantId, "QUOTATION");

    return tx.quotation.create({
      data: {
        tenantId,
        quotationNumber,
        leadName: input.leadName,
        leadPhone: input.leadPhone,
        leadEmail: input.leadEmail ?? null,
        status: QuotationStatus.DRAFT,
        sourceType: QuotationSourceType.MANUAL,
        siteAddress,
        company: input.company ?? null,
        isBulkEnquiry: input.isBulkEnquiry,
        notes: input.notes ?? null,
        items: {
          create: input.items.map((item, i) => ({
            variantId: item.variantId ?? null,
            description: item.description,
            sourceDescription: item.description,
            quantity: new Prisma.Decimal(item.quantity),
            unit: item.unit ? normaliseUnit(item.unit) : undefined,
            // Pre-pricing enquiry: staff price this later in the existing
            // quotation review flow, not here.
            unitPrice: 0,
            taxPercent: new Prisma.Decimal(0),
            taxAmount: 0,
            totalAmount: 0,
            isAiMatched: false,
            isConfirmed: true,
            sortOrder: i,
          })),
        },
      },
      select: { id: true, quotationNumber: true, status: true },
    });
  });

  res.status(201).json(quotation);
}
