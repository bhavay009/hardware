import { DiscountType, GstTreatment, Prisma } from "@prisma/client";
import type { PrismaTx } from "@/lib/prisma";
import { NotFoundError } from "@/lib/errors";
import { percentOf, roundPaise, type Paise } from "@/lib/money";

/**
 * Pricing and GST.
 *
 * Both are pure-ish computation over data the caller supplies, deliberately
 * separated from the order service. That separation is what lets the quotation
 * builder, the cart, and the AI voice assistant all price a basket identically
 * — one implementation, not three that drift.
 */

/* ── Price resolution ───────────────────────────────────────────────────────
   Precedence, highest first:
     1. Price-tier entry matching the customer's tier AND quantity break
     2. Price-tier default discount percentage
     3. Time-boxed promotional discount on the variant
     4. The variant's list selling price
   Only one applies — discounts never stack. Stacking is how a contractor ends
   up buying below cost. */

export interface ResolvedPrice {
  unitPrice: Paise;
  mrp: Paise;
  listPrice: Paise;
  discountAmount: Paise;
  source: "TIER_ENTRY" | "TIER_DEFAULT" | "PROMOTION" | "LIST";
}

export async function resolveUnitPrice(
  tx: PrismaTx,
  tenantId: string,
  variantId: string,
  quantity: Prisma.Decimal,
  priceTierId?: string | null,
): Promise<ResolvedPrice> {
  const variant = await tx.productVariant.findFirst({
    where: { id: variantId, tenantId, deletedAt: null },
    select: {
      sellingPrice: true,
      mrp: true,
      discountType: true,
      discountValue: true,
      discountStartsAt: true,
      discountEndsAt: true,
    },
  });
  if (!variant) throw new NotFoundError("Product variant");

  const list = variant.sellingPrice;

  if (priceTierId) {
    // Highest minQuantity that the ordered quantity satisfies — i.e. the best
    // break the customer has actually earned.
    const entry = await tx.priceTierEntry.findFirst({
      where: { priceTierId, variantId, minQuantity: { lte: quantity } },
      orderBy: { minQuantity: "desc" },
      select: { price: true },
    });

    if (entry) {
      return {
        unitPrice: entry.price,
        mrp: variant.mrp,
        listPrice: list,
        discountAmount: Math.max(0, list - entry.price),
        source: "TIER_ENTRY",
      };
    }

    const tier = await tx.priceTier.findFirst({
      where: { id: priceTierId, tenantId, isActive: true },
      select: { defaultDiscountPercent: true },
    });

    if (tier && tier.defaultDiscountPercent.greaterThan(0)) {
      const discount = percentOf(list, tier.defaultDiscountPercent);
      return {
        unitPrice: list - discount,
        mrp: variant.mrp,
        listPrice: list,
        discountAmount: discount,
        source: "TIER_DEFAULT",
      };
    }
  }

  const promo = activePromotionalDiscount(variant, list);
  if (promo > 0) {
    return {
      unitPrice: list - promo,
      mrp: variant.mrp,
      listPrice: list,
      discountAmount: promo,
      source: "PROMOTION",
    };
  }

  return { unitPrice: list, mrp: variant.mrp, listPrice: list, discountAmount: 0, source: "LIST" };
}

function activePromotionalDiscount(
  variant: {
    discountType: DiscountType | null;
    discountValue: number | null;
    discountStartsAt: Date | null;
    discountEndsAt: Date | null;
  },
  listPrice: Paise,
): Paise {
  if (!variant.discountType || variant.discountValue === null) return 0;

  const now = new Date();
  if (variant.discountStartsAt && now < variant.discountStartsAt) return 0;
  if (variant.discountEndsAt && now > variant.discountEndsAt) return 0;

  const raw =
    variant.discountType === DiscountType.PERCENTAGE
      ? percentOf(listPrice, variant.discountValue)
      : variant.discountValue;

  // Never let a misconfigured discount produce a negative price.
  return Math.min(Math.max(raw, 0), listPrice);
}

/* ── GST ────────────────────────────────────────────────────────────────────
   Two rules decide everything:

   1. Place of supply. Seller state == buyer state -> CGST + SGST, each half the
      rate. Different states -> IGST at the full rate. Getting this backwards
      makes the return unfilable, so it is decided once, frozen onto the
      invoice, and never recomputed at render time.

   2. Tax is computed per line and summed. Computing on the order total and
      back-allocating produces rounding differences that fail reconciliation
      against the HSN-wise summary in GSTR-1. */

export interface TaxBreakup {
  taxableAmount: Paise;
  cgstAmount: Paise;
  sgstAmount: Paise;
  igstAmount: Paise;
  cessAmount: Paise;
  totalTax: Paise;
  isInterState: boolean;
}

export function computeLineTax(input: {
  taxableAmount: Paise;
  ratePercent: Prisma.Decimal | number;
  cessPercent?: Prisma.Decimal | number;
  sellerStateCode: string;
  placeOfSupplyStateCode: string;
  treatment?: GstTreatment;
}): TaxBreakup {
  const isInterState = input.sellerStateCode !== input.placeOfSupplyStateCode;

  const empty: TaxBreakup = {
    taxableAmount: input.taxableAmount,
    cgstAmount: 0, sgstAmount: 0, igstAmount: 0, cessAmount: 0,
    totalTax: 0, isInterState,
  };

  // Exports and SEZ supplies are zero-rated; composition dealers cannot charge
  // GST on their outward supplies at all.
  if (
    input.treatment === GstTreatment.EXPORT ||
    input.treatment === GstTreatment.SEZ ||
    input.treatment === GstTreatment.COMPOSITION
  ) {
    return empty;
  }

  const rate = new Prisma.Decimal(input.ratePercent);
  const cessRate = new Prisma.Decimal(input.cessPercent ?? 0);

  const cessAmount = cessRate.greaterThan(0) ? percentOf(input.taxableAmount, cessRate) : 0;

  if (isInterState) {
    const igst = percentOf(input.taxableAmount, rate);
    return { ...empty, igstAmount: igst, cessAmount, totalTax: igst + cessAmount };
  }

  // Split the *total* tax rather than rounding each half independently: two
  // independent roundings can make CGST + SGST differ from the equivalent IGST
  // by a paisa, which auditors do notice.
  const total = percentOf(input.taxableAmount, rate);
  const cgst = roundPaise(total / 2);
  const sgst = total - cgst;

  return { ...empty, cgstAmount: cgst, sgstAmount: sgst, cessAmount, totalTax: total + cessAmount };
}

export function sumTaxBreakups(breakups: TaxBreakup[]): TaxBreakup {
  return breakups.reduce<TaxBreakup>(
    (acc, b) => ({
      taxableAmount: acc.taxableAmount + b.taxableAmount,
      cgstAmount: acc.cgstAmount + b.cgstAmount,
      sgstAmount: acc.sgstAmount + b.sgstAmount,
      igstAmount: acc.igstAmount + b.igstAmount,
      cessAmount: acc.cessAmount + b.cessAmount,
      totalTax: acc.totalTax + b.totalTax,
      isInterState: b.isInterState || acc.isInterState,
    }),
    {
      taxableAmount: 0, cgstAmount: 0, sgstAmount: 0, igstAmount: 0,
      cessAmount: 0, totalTax: 0, isInterState: false,
    },
  );
}

/**
 * India uses a two-digit state code on every GSTIN (the first two characters).
 * When a buyer supplies a GSTIN it is authoritative for place of supply,
 * overriding the address — that is the statutory rule.
 */
export function stateCodeFromGstin(gstin: string | null | undefined): string | null {
  if (!gstin || gstin.length < 2) return null;
  const code = gstin.slice(0, 2);
  return /^\d{2}$/.test(code) ? code : null;
}
