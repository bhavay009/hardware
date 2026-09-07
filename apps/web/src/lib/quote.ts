/**
 * Quote requests over WhatsApp and email.
 *
 * The shop takes enquiries the way it already does — a message on WhatsApp —
 * rather than forcing customers through a checkout. The site's job is to make
 * that message *complete*: item, size, quantity and SKU, already typed out, so
 * the reply can be a price instead of four rounds of "which one?".
 *
 * No backend call is involved. These build a link; the customer's own WhatsApp
 * or mail app sends it, from their number, into the shop's existing inbox. That
 * means it keeps working whether or not the API is up, and there is no message
 * queue to babysit.
 */

import { SHOP } from "@/config/shop";

export interface QuoteLine {
  productName: string;
  variantName?: string | null;
  sku?: string | null;
  quantity: number;
  unit?: string | null;
}

export interface QuoteRequest {
  lines: QuoteLine[];
  /** Optional free text the customer adds — site address, urgency, brand pref. */
  note?: string;
  /** Where the enquiry came from, so the shop knows what they were looking at. */
  source?: string;
  /** Supply to keep the reference stable across re-renders; generated if absent. */
  reference?: string;
}

/**
 * A short, human-readable reference: ENQ-YYMMDD-XXXX.
 *
 * Gives both sides something to quote back — "regarding ENQ-260803-4821" beats
 * "the message you sent yesterday" when a shop is handling thirty enquiries a
 * day. Generated client-side and deliberately not stored: it labels a
 * conversation, it is not a document number, so it never has to be gapless.
 */
export function enquiryReference(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "2-digit",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const stamp = `${get("year")}${get("month")}${get("day")}`;
  const suffix = Math.floor(1000 + Math.random() * 9000);
  return `ENQ-${stamp}-${suffix}`;
}

/** "3 Aug 2026", in the shop's timezone. */
function formatDate(date = new Date()): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

/**
 * One item, laid out over two lines so the name is never crowded by the size
 * and code. WhatsApp has no tables, so vertical structure is the only way to
 * keep a twelve-line list readable.
 */
function formatLine(line: QuoteLine, index: number): string {
  const n = String(index + 1).padStart(2, "0");
  const rows = [`${n}. ${line.productName}`];

  const detail: string[] = [];
  if (line.variantName) detail.push(line.variantName);
  if (line.sku) detail.push(line.sku);

  const qty = line.unit
    ? `Qty: ${line.quantity} ${line.unit.toLowerCase()}`
    : `Qty: ${line.quantity}`;
  detail.push(qty);

  // Indented continuation line, so the numbering column stays clean.
  rows.push(`    ${detail.join("  |  ")}`);
  return rows.join("\n");
}

/**
 * The enquiry, formatted as a quotation request.
 *
 * `*asterisks*` are WhatsApp's bold syntax, so the headings render as bold in
 * the chat rather than as literal characters. The same text is reused for email,
 * where the asterisks read as plain emphasis and do no harm — one body, one
 * shape, so an enquiry looks the same whichever way it arrives.
 */
export function buildQuoteMessage(request: QuoteRequest): string {
  const reference = request.reference ?? enquiryReference();
  const out: string[] = [
    "*QUOTATION REQUEST*",
    SHOP.name,
    "",
    `Ref: ${reference}`,
    `Date: ${formatDate()}`,
    "",
    `*Items (${request.lines.length})*`,
  ];

  request.lines.forEach((line, i) => out.push(formatLine(line, i)));

  if (request.note?.trim()) {
    out.push("", "*Note*", request.note.trim());
  }

  out.push(
    "",
    "Please share your best rate, GST and availability for the above.",
    "Thank you.",
  );

  return out.join("\n");
}

/**
 * wa.me deep link. Works on phones (opens the app) and desktop (opens WhatsApp
 * Web), which is why it is preferred over the api.whatsapp.com form.
 */
export function whatsappQuoteUrl(request: QuoteRequest): string {
  const text = encodeURIComponent(buildQuoteMessage(request));
  return `https://wa.me/${SHOP.whatsapp}?text=${text}`;
}

/**
 * mailto: fallback. Only ever surfaced when an address is configured — see
 * `emailEnabled` in config/shop.ts.
 */
export function emailQuoteUrl(request: QuoteRequest): string {
  const subject = encodeURIComponent(
    request.lines.length === 1
      ? `Quotation request — ${request.lines[0]!.productName}`
      : `Quotation request — ${request.lines.length} items`,
  );
  const body = encodeURIComponent(buildQuoteMessage(request));
  return `mailto:${SHOP.email}?subject=${subject}&body=${body}`;
}
