import { describe, it, expect } from "vitest";
import {
  buildQuoteMessage,
  whatsappQuoteUrl,
  emailQuoteUrl,
  enquiryReference,
} from "@/lib/quote";
import { SHOP } from "@/config/shop";

/**
 * The quote message is the product's most important output — it is the thing
 * that actually reaches the shop. If it loses a SKU or mangles a quantity, the
 * shop quotes the wrong item, so the shape is worth pinning down.
 */

describe("buildQuoteMessage", () => {
  it("includes product, variant, quantity, unit and SKU on one line", () => {
    const msg = buildQuoteMessage({
      lines: [
        {
          productName: "Wallmont FRP Manhole Cover",
          variantName: '24" x 24"',
          sku: "MHC-WAL-2424",
          quantity: 2,
          unit: "PIECE",
        },
      ],
    });

    expect(msg).toContain("01. Wallmont FRP Manhole Cover");
    expect(msg).toContain('24" x 24"  |  MHC-WAL-2424  |  Qty: 2 piece');
  });

  it("numbers multiple lines in order", () => {
    const msg = buildQuoteMessage({
      lines: [
        { productName: "Birla HIL Wall Putty", quantity: 10, unit: "BAG" },
        { productName: "Astral CPVC Pro Pipe", quantity: 20, unit: "PIECE" },
        { productName: "Berger Easy Clean", quantity: 4, unit: "LITRE" },
      ],
    });

    expect(msg).toContain("01. Birla HIL Wall Putty");
    expect(msg).toContain("02. Astral CPVC Pro Pipe");
    expect(msg).toContain("03. Berger Easy Clean");
    expect(msg).toContain("*Items (3)*");
  });

  it("omits variant and SKU when absent rather than printing empty brackets", () => {
    const msg = buildQuoteMessage({
      lines: [{ productName: "RCC Precast Chamber Ring", quantity: 3 }],
    });

    expect(msg).toContain("01. RCC Precast Chamber Ring");
    expect(msg).toContain("Qty: 3");
    // No empty separators left where the size and code would have been.
    expect(msg).not.toContain("|  |");
    expect(msg).not.toMatch(/\|\s*$/m);
  });

  it("includes a note only when one is given", () => {
    const withNote = buildQuoteMessage({
      lines: [{ productName: "Cement", quantity: 1 }],
      note: "Deliver to Sector 12 site",
    });
    expect(withNote).toContain("*Note*");
    expect(withNote).toContain("Deliver to Sector 12 site");

    const without = buildQuoteMessage({ lines: [{ productName: "Cement", quantity: 1 }] });
    expect(without).not.toContain("*Note*");
  });

  it("ignores a note that is only whitespace", () => {
    const msg = buildQuoteMessage({
      lines: [{ productName: "Cement", quantity: 1 }],
      note: "   \n  ",
    });
    expect(msg).not.toContain("*Note*");
  });
});

describe("whatsappQuoteUrl", () => {
  it("targets the shop's number and percent-encodes the message", () => {
    const url = whatsappQuoteUrl({
      lines: [{ productName: "Astral Opto 3-Layer Water Tank", quantity: 1, unit: "PIECE" }],
    });

    expect(url.startsWith(`https://wa.me/${SHOP.whatsapp}?text=`)).toBe(true);
    // Newlines and spaces must be encoded or the link truncates at the first space.
    expect(url).not.toMatch(/[\s\n]/);
    expect(decodeURIComponent(url.split("text=")[1]!)).toContain("Astral Opto 3-Layer Water Tank");
  });

  it("survives characters that would otherwise break a URL", () => {
    const url = whatsappQuoteUrl({
      lines: [{ productName: 'Pipe 1/2" & tee', variantName: "A#1", quantity: 1 }],
    });
    expect(url).not.toContain('"');
    expect(url).not.toContain("#");
    expect(decodeURIComponent(url.split("text=")[1]!)).toContain('Pipe 1/2" & tee');
  });
});

describe("emailQuoteUrl", () => {
  it("names the single item in the subject", () => {
    const url = emailQuoteUrl({
      lines: [{ productName: "Birlanu Tough Tile Adhesive", quantity: 5, unit: "BAG" }],
    });
    expect(decodeURIComponent(url)).toContain("Quotation request — Birlanu Tough Tile Adhesive");
  });

  it("counts items in the subject when there is more than one", () => {
    const url = emailQuoteUrl({
      lines: [
        { productName: "A", quantity: 1 },
        { productName: "B", quantity: 1 },
        { productName: "C", quantity: 1 },
      ],
    });
    expect(decodeURIComponent(url)).toContain("Quotation request — 3 items");
  });
});

describe("quotation formatting", () => {
  it("opens with a bold heading, the shop name, a reference and a date", () => {
    const msg = buildQuoteMessage({
      lines: [{ productName: "Cement", quantity: 1 }],
      reference: "ENQ-260803-4821",
    });
    const head = msg.split("\n");
    expect(head[0]).toBe("*QUOTATION REQUEST*");
    expect(head[1]).toBe(SHOP.name);
    expect(msg).toContain("Ref: ENQ-260803-4821");
    expect(msg).toMatch(/Date: \d{1,2} \w{3} \d{4}/);
  });

  it("asks for rate, GST and availability — the three things a shop must reply with", () => {
    const msg = buildQuoteMessage({ lines: [{ productName: "Cement", quantity: 1 }] });
    expect(msg).toContain("best rate, GST and availability");
  });

  it("uses a supplied reference verbatim rather than generating a new one", () => {
    const a = buildQuoteMessage({ lines: [{ productName: "X", quantity: 1 }], reference: "ENQ-1" });
    const b = buildQuoteMessage({ lines: [{ productName: "X", quantity: 1 }], reference: "ENQ-1" });
    expect(a).toBe(b);
  });
});

describe("enquiryReference", () => {
  it("is ENQ-YYMMDD-XXXX", () => {
    expect(enquiryReference(new Date("2026-08-03T06:00:00Z"))).toMatch(/^ENQ-260803-\d{4}$/);
  });

  it("uses the IST date, not the server's", () => {
    // 2026-08-03 23:00 UTC is already 4 Aug in Kolkata (+05:30). A shop in
    // Delhi reading "3 Aug" on a message sent on the 4th is a support call.
    expect(enquiryReference(new Date("2026-08-03T23:00:00Z"))).toMatch(/^ENQ-260804-/);
  });

  it("varies between calls so two enquiries the same day do not collide", () => {
    const refs = new Set(Array.from({ length: 40 }, () => enquiryReference()));
    expect(refs.size).toBeGreaterThan(1);
  });
});
