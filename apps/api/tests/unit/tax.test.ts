import { describe, expect, it } from "vitest";
import { GstTreatment, Prisma } from "@prisma/client";
import { computeLineTax, stateCodeFromGstin, sumTaxBreakups } from "@/modules/pricing/pricing.service";

/**
 * GST.
 *
 * Two rules decide every invoice in the system, and getting either backwards
 * makes the return unfilable:
 *
 *   1. Same state → CGST + SGST. Different state → IGST.
 *   2. Tax is computed per line and summed — never on the total and
 *      back-allocated, which produces rounding that fails reconciliation
 *      against the HSN-wise summary.
 */

const RAJASTHAN = "08";
const MAHARASHTRA = "27";

describe("computeLineTax — intra-state", () => {
  const result = computeLineTax({
    taxableAmount: 395000,
    ratePercent: 18,
    sellerStateCode: RAJASTHAN,
    placeOfSupplyStateCode: RAJASTHAN,
  });

  it("splits into CGST and SGST", () => {
    expect(result.cgstAmount).toBe(35550);
    expect(result.sgstAmount).toBe(35550);
  });

  it("charges no IGST", () => {
    expect(result.igstAmount).toBe(0);
  });

  it("reports the total tax", () => {
    expect(result.totalTax).toBe(71100);
  });

  it("flags the supply as intra-state", () => {
    expect(result.isInterState).toBe(false);
  });
});

describe("computeLineTax — inter-state", () => {
  const result = computeLineTax({
    taxableAmount: 395000,
    ratePercent: 18,
    sellerStateCode: RAJASTHAN,
    placeOfSupplyStateCode: MAHARASHTRA,
  });

  it("charges IGST at the full rate", () => {
    expect(result.igstAmount).toBe(71100);
  });

  it("charges no CGST or SGST", () => {
    expect(result.cgstAmount).toBe(0);
    expect(result.sgstAmount).toBe(0);
  });

  it("flags the supply as inter-state", () => {
    expect(result.isInterState).toBe(true);
  });
});

describe("computeLineTax — the odd-paisa split", () => {
  /**
   * The reason CGST/SGST is derived by splitting the *total* rather than
   * rounding each half independently: two independent roundings can make
   * CGST + SGST differ from the equivalent IGST by a paisa, and auditors do
   * notice.
   */
  it("keeps CGST + SGST exactly equal to the equivalent IGST", () => {
    const amounts = [1, 7, 33, 101, 999, 12345, 395001, 777777];

    for (const taxableAmount of amounts) {
      const intra = computeLineTax({
        taxableAmount,
        ratePercent: 18,
        sellerStateCode: RAJASTHAN,
        placeOfSupplyStateCode: RAJASTHAN,
      });
      const inter = computeLineTax({
        taxableAmount,
        ratePercent: 18,
        sellerStateCode: RAJASTHAN,
        placeOfSupplyStateCode: MAHARASHTRA,
      });

      expect(intra.cgstAmount + intra.sgstAmount).toBe(inter.igstAmount);
    }
  });

  it("never loses a paisa in the halving", () => {
    // 5 paise at 18% = 0.9 → 1 paisa total, which cannot split evenly.
    const r = computeLineTax({
      taxableAmount: 5,
      ratePercent: 18,
      sellerStateCode: RAJASTHAN,
      placeOfSupplyStateCode: RAJASTHAN,
    });
    expect(r.cgstAmount + r.sgstAmount).toBe(r.totalTax);
  });
});

describe("computeLineTax — cess", () => {
  it("adds cess on top of GST", () => {
    const r = computeLineTax({
      taxableAmount: 100000,
      ratePercent: 18,
      cessPercent: 12,
      sellerStateCode: RAJASTHAN,
      placeOfSupplyStateCode: RAJASTHAN,
    });
    expect(r.cessAmount).toBe(12000);
    expect(r.totalTax).toBe(18000 + 12000);
  });
});

describe("computeLineTax — zero-rated treatments", () => {
  it.each([GstTreatment.EXPORT, GstTreatment.SEZ, GstTreatment.COMPOSITION])(
    "charges nothing for %s",
    (treatment) => {
      const r = computeLineTax({
        taxableAmount: 395000,
        ratePercent: 18,
        sellerStateCode: RAJASTHAN,
        placeOfSupplyStateCode: MAHARASHTRA,
        treatment,
      });
      expect(r.totalTax).toBe(0);
      expect(r.cgstAmount).toBe(0);
      expect(r.sgstAmount).toBe(0);
      expect(r.igstAmount).toBe(0);
    },
  );

  it("still charges normally for a REGULAR dealer", () => {
    const r = computeLineTax({
      taxableAmount: 100000,
      ratePercent: 18,
      sellerStateCode: RAJASTHAN,
      placeOfSupplyStateCode: RAJASTHAN,
      treatment: GstTreatment.REGULAR,
    });
    expect(r.totalTax).toBe(18000);
  });
});

describe("sumTaxBreakups", () => {
  it("sums the parts and preserves the inter-state flag", () => {
    const a = computeLineTax({
      taxableAmount: 100000, ratePercent: 18,
      sellerStateCode: RAJASTHAN, placeOfSupplyStateCode: RAJASTHAN,
    });
    const b = computeLineTax({
      taxableAmount: 200000, ratePercent: 12,
      sellerStateCode: RAJASTHAN, placeOfSupplyStateCode: RAJASTHAN,
    });

    const total = sumTaxBreakups([a, b]);
    expect(total.taxableAmount).toBe(300000);
    expect(total.cgstAmount).toBe(a.cgstAmount + b.cgstAmount);
    expect(total.totalTax).toBe(a.totalTax + b.totalTax);
  });

  it("returns zeroes for an empty basket", () => {
    const total = sumTaxBreakups([]);
    expect(total.taxableAmount).toBe(0);
    expect(total.totalTax).toBe(0);
  });
});

describe("stateCodeFromGstin", () => {
  it("reads the state code from the first two characters", () => {
    expect(stateCodeFromGstin("08ABCDE1234F1Z5")).toBe("08");
    expect(stateCodeFromGstin("27AABCU9603R1ZM")).toBe("27");
  });

  it("returns null when there is no GSTIN — an unregistered buyer", () => {
    expect(stateCodeFromGstin(null)).toBeNull();
    expect(stateCodeFromGstin(undefined)).toBeNull();
    expect(stateCodeFromGstin("")).toBeNull();
  });

  it("returns null for a malformed prefix rather than guessing", () => {
    expect(stateCodeFromGstin("AB CDE1234F1Z5")).toBeNull();
  });
});

describe("Decimal rate handling", () => {
  it("accepts a Prisma.Decimal rate as the database supplies it", () => {
    const r = computeLineTax({
      taxableAmount: 100000,
      ratePercent: new Prisma.Decimal("18.000"),
      sellerStateCode: RAJASTHAN,
      placeOfSupplyStateCode: RAJASTHAN,
    });
    expect(r.totalTax).toBe(18000);
  });
});
