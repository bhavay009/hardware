import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import {
  amountInWords,
  multiplyPaise,
  percentOf,
  roundOffToRupee,
  roundPaise,
} from "@/lib/money";

/**
 * Money arithmetic.
 *
 * This is the highest-value unit test in the codebase: every number a customer
 * sees, every invoice line, and every GST return figure passes through these
 * four functions. A rounding bug here is invisible until an auditor finds it.
 */

describe("multiplyPaise", () => {
  it("multiplies by a whole quantity", () => {
    expect(multiplyPaise(39500, 10)).toBe(395000);
  });

  it("handles fractional quantities — cement and steel sell in fractions", () => {
    expect(multiplyPaise(39500, new Prisma.Decimal("2.5"))).toBe(98750);
  });

  it("rounds half-up at the paisa, never truncating", () => {
    // 333 × 1.5 = 499.5 paise → 500, not 499.
    expect(multiplyPaise(333, new Prisma.Decimal("1.5"))).toBe(500);
  });

  it("does not accumulate float error across a realistic basket", () => {
    // The classic 0.1 + 0.2 problem, in the shape it would actually appear.
    const lines = Array.from({ length: 100 }, () => multiplyPaise(1010, new Prisma.Decimal("0.1")));
    expect(lines.reduce((a, b) => a + b, 0)).toBe(10100);
  });

  it("returns zero for a zero quantity", () => {
    expect(multiplyPaise(39500, 0)).toBe(0);
  });
});

describe("percentOf", () => {
  it("computes 18% GST on a round amount", () => {
    expect(percentOf(395000, 18)).toBe(71100);
  });

  it("computes 5% GST", () => {
    expect(percentOf(100000, 5)).toBe(5000);
  });

  it("handles fractional rates such as 2.5% cess", () => {
    expect(percentOf(100000, new Prisma.Decimal("2.5"))).toBe(2500);
  });

  it("rounds half-up on an odd paisa", () => {
    // 1 paisa at 50% = 0.5 → 1
    expect(percentOf(1, 50)).toBe(1);
  });

  it("returns zero for a zero rate — exempt goods", () => {
    expect(percentOf(395000, 0)).toBe(0);
  });
});

describe("roundPaise", () => {
  it("rounds half away from zero, not banker's rounding", () => {
    // Banker's rounding would give 2 here. GST expects 3.
    expect(roundPaise(new Prisma.Decimal("2.5"))).toBe(3);
    expect(roundPaise(new Prisma.Decimal("3.5"))).toBe(4);
  });
});

describe("roundOffToRupee", () => {
  it("rounds an invoice total to the nearest rupee and reports the difference", () => {
    const { rounded, roundOff } = roundOffToRupee(466149);
    expect(rounded).toBe(466100);
    expect(roundOff).toBe(-49);
  });

  it("rounds up when the paisa part is 50 or more", () => {
    const { rounded, roundOff } = roundOffToRupee(466150);
    expect(rounded).toBe(466200);
    expect(roundOff).toBe(50);
  });

  it("leaves an exact rupee amount untouched", () => {
    expect(roundOffToRupee(466100)).toEqual({ rounded: 466100, roundOff: 0 });
  });

  it("keeps the invariant total + roundOff === rounded", () => {
    for (const total of [1, 49, 50, 99, 12345, 999999]) {
      const { rounded, roundOff } = roundOffToRupee(total);
      expect(total + roundOff).toBe(rounded);
    }
  });
});

describe("amountInWords", () => {
  it("writes a simple amount", () => {
    expect(amountInWords(466100)).toBe("Four Thousand Six Hundred Sixty One Rupees Only");
  });

  it("uses the Indian numbering system — lakh, not hundred-thousand", () => {
    expect(amountInWords(10000000)).toContain("One Lakh");
  });

  it("uses crore above a hundred lakh", () => {
    expect(amountInWords(1000000000)).toContain("One Crore");
  });

  it("includes paise when present", () => {
    expect(amountInWords(466150)).toContain("Fifty Paise");
  });

  it("handles zero", () => {
    expect(amountInWords(0)).toBe("Zero Rupees Only");
  });

  it("handles the teens correctly", () => {
    // 1500 paise = ₹15 — a range naive implementations get wrong.
    expect(amountInWords(1500)).toBe("Fifteen Rupees Only");
  });
});
