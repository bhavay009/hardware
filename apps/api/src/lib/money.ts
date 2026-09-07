import { Prisma } from "@prisma/client";

/**
 * Money is an integer count of paise, everywhere. These helpers exist so the
 * rounding rule lives in exactly one place.
 *
 * Rounding is half-up at the final step of each line, never mid-computation —
 * that matches how GST invoices are expected to add up, and it means the sum of
 * the lines always equals the printed total.
 */

export type Paise = number;

/** Multiply paise by a decimal quantity and round to whole paise. */
export function multiplyPaise(amount: Paise, quantity: Prisma.Decimal | number | string): Paise {
  const q = new Prisma.Decimal(quantity);
  return roundPaise(new Prisma.Decimal(amount).mul(q));
}

/** Apply a percentage (e.g. 18 for 18%) to a paise amount. */
export function percentOf(amount: Paise, percent: Prisma.Decimal | number | string): Paise {
  const p = new Prisma.Decimal(percent);
  return roundPaise(new Prisma.Decimal(amount).mul(p).div(100));
}

export function roundPaise(value: Prisma.Decimal | number): Paise {
  const d = value instanceof Prisma.Decimal ? value : new Prisma.Decimal(value);
  return d.toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP).toNumber();
}

/**
 * Invoice totals are rounded to the nearest rupee; the difference is recorded
 * as an explicit round-off line rather than silently absorbed, because it has
 * to reconcile against the tax breakup.
 */
export function roundOffToRupee(total: Paise): { rounded: Paise; roundOff: Paise } {
  const rounded = Math.round(total / 100) * 100;
  return { rounded, roundOff: rounded - total };
}

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
  "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function twoDigits(n: number): string {
  if (n < 20) return ONES[n] ?? "";
  const t = TENS[Math.floor(n / 10)] ?? "";
  const o = ONES[n % 10] ?? "";
  return o ? `${t} ${o}` : t;
}

/**
 * Amount in words, Indian numbering (crore/lakh/thousand). Legally expected on
 * a tax invoice, so it is computed server-side rather than in the PDF template.
 */
export function amountInWords(paise: Paise): string {
  const rupees = Math.floor(Math.abs(paise) / 100);
  const paisaPart = Math.abs(paise) % 100;
  if (rupees === 0 && paisaPart === 0) return "Zero Rupees Only";

  const groups: Array<[number, string]> = [
    [Math.floor(rupees / 10000000), "Crore"],
    [Math.floor((rupees % 10000000) / 100000), "Lakh"],
    [Math.floor((rupees % 100000) / 1000), "Thousand"],
    [Math.floor((rupees % 1000) / 100), "Hundred"],
    [rupees % 100, ""],
  ];

  const parts = groups
    .filter(([value]) => value > 0)
    .map(([value, label]) => `${twoDigits(value)}${label ? ` ${label}` : ""}`);

  let out = parts.join(" ").trim();
  if (paisaPart > 0) out += ` and ${twoDigits(paisaPart)} Paise`;
  return `${out} Rupees Only`.replace(/\s+/g, " ");
}
