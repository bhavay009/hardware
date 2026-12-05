import { describe, it, expect, beforeEach } from "vitest";

import { useEnquiryStore, enquiryItemCount, type EnquiryLine } from "@/stores/enquiry-store";
import { buildQuoteMessage, whatsappQuoteUrl } from "@/lib/quote";
import { SHOP } from "@/config/shop";

/**
 * The enquiry list is the one piece of state the customer builds by hand, and
 * it is the input to the only thing this site does. If an item silently fails
 * to land in it, the shop receives an incomplete quotation request and never
 * knows. These tests drive the real store, not a mock of it.
 *
 * `skipHydration` means the store never touches localStorage until
 * `rehydrate()` is called, so it runs fine outside a browser.
 */

const PUTTY: Omit<EnquiryLine, "quantity"> = {
  variantId: "v-putty-40",
  productName: "Birla HIL Wall Putty",
  productSlug: "birla-hil-wall-putty",
  variantName: "40 kg bag",
  sku: "ADH-HIL-PUT-40",
  unit: "BAG",
  unitLabel: "BAG",
};

const PIPE: Omit<EnquiryLine, "quantity"> = {
  variantId: "v-cpvc-15",
  productName: "Astral CPVC Pro Pipe",
  productSlug: "astral-cpvc-pro-pipe",
  variantName: '1/2" (15 mm)',
  sku: "PLB-AST-CPVC-15",
  unit: "PIECE",
  unitLabel: "PIECE",
};

beforeEach(() => {
  useEnquiryStore.getState().clear();
});

describe("adding items to the list", () => {
  it("adds an item with its quantity", () => {
    useEnquiryStore.getState().add(PUTTY, 10);

    const { lines } = useEnquiryStore.getState();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      variantId: "v-putty-40",
      productName: "Birla HIL Wall Putty",
      sku: "ADH-HIL-PUT-40",
      quantity: 10,
    });
  });

  it("defaults to a quantity of 1", () => {
    useEnquiryStore.getState().add(PIPE);
    expect(useEnquiryStore.getState().lines[0]!.quantity).toBe(1);
  });

  it("keeps separate products as separate lines", () => {
    useEnquiryStore.getState().add(PUTTY, 5);
    useEnquiryStore.getState().add(PIPE, 20);
    expect(useEnquiryStore.getState().lines).toHaveLength(2);
  });

  it("tops up the quantity instead of duplicating the same variant", () => {
    // Adding the same item twice is what a customer does when they forget they
    // already added it. Two identical rows would be sent to the shop as two
    // separate line items.
    useEnquiryStore.getState().add(PUTTY, 5);
    useEnquiryStore.getState().add(PUTTY, 3);

    const { lines } = useEnquiryStore.getState();
    expect(lines).toHaveLength(1);
    expect(lines[0]!.quantity).toBe(8);
  });
});

describe("editing the list", () => {
  it("changes a quantity", () => {
    useEnquiryStore.getState().add(PUTTY, 5);
    useEnquiryStore.getState().setQuantity("v-putty-40", 12);
    expect(useEnquiryStore.getState().lines[0]!.quantity).toBe(12);
  });

  it("removes a line when its quantity is stepped down to zero", () => {
    useEnquiryStore.getState().add(PUTTY, 1);
    useEnquiryStore.getState().setQuantity("v-putty-40", 0);
    expect(useEnquiryStore.getState().lines).toHaveLength(0);
  });

  it("removes only the named line", () => {
    useEnquiryStore.getState().add(PUTTY, 5);
    useEnquiryStore.getState().add(PIPE, 20);
    useEnquiryStore.getState().remove("v-putty-40");

    const { lines } = useEnquiryStore.getState();
    expect(lines).toHaveLength(1);
    expect(lines[0]!.variantId).toBe("v-cpvc-15");
  });

  it("clears everything", () => {
    useEnquiryStore.getState().add(PUTTY, 5);
    useEnquiryStore.getState().add(PIPE, 20);
    useEnquiryStore.getState().clear();
    expect(useEnquiryStore.getState().lines).toHaveLength(0);
  });
});

describe("the header badge count", () => {
  it("sums quantities across lines, not the number of lines", () => {
    useEnquiryStore.getState().add(PUTTY, 10);
    useEnquiryStore.getState().add(PIPE, 20);
    expect(enquiryItemCount(useEnquiryStore.getState().lines)).toBe(30);
  });

  it("is zero for an empty list", () => {
    expect(enquiryItemCount([])).toBe(0);
  });
});

describe("end to end: list → WhatsApp message", () => {
  it("carries every item, size, SKU and quantity into the message", () => {
    useEnquiryStore.getState().add(PUTTY, 10);
    useEnquiryStore.getState().add(PIPE, 20);

    const lines = useEnquiryStore.getState().lines;
    const message = buildQuoteMessage({
      lines: lines.map((l) => ({
        productName: l.productName,
        variantName: l.variantName,
        sku: l.sku,
        quantity: l.quantity,
        unit: l.unit,
      })),
      reference: "ENQ-260803-0001",
    });

    expect(message).toContain("*Items (2)*");

    expect(message).toContain("01. Birla HIL Wall Putty");
    expect(message).toContain("40 kg bag  |  ADH-HIL-PUT-40  |  Qty: 10 bag");

    expect(message).toContain("02. Astral CPVC Pro Pipe");
    expect(message).toContain('1/2" (15 mm)  |  PLB-AST-CPVC-15  |  Qty: 20 piece');
  });

  it("sends to the separately configured WhatsApp destination", () => {
    useEnquiryStore.getState().add(PUTTY, 10);

    const url = whatsappQuoteUrl({
      lines: useEnquiryStore.getState().lines.map((l) => ({
        productName: l.productName,
        quantity: l.quantity,
        unit: l.unit,
      })),
    });

    expect(url.startsWith(`https://wa.me/${SHOP.whatsapp}?text=`)).toBe(true);
    expect(SHOP.whatsapp).toBe("918448619046");
    expect(SHOP.phones[0]).toBe("8826835746");
  });

  it("actually writes the list to localStorage, so a refresh keeps it", async () => {
    useEnquiryStore.getState().add(PUTTY, 7);
    useEnquiryStore.getState().add(PIPE, 3);

    const raw = localStorage.getItem("shree-luxmi-enquiry-v2");
    expect(raw).not.toBeNull();

    const saved = JSON.parse(raw!) as { state: { lines: EnquiryLine[] } };
    expect(saved.state.lines).toHaveLength(2);
    expect(saved.state.lines[0]).toMatchObject({
      sku: "ADH-HIL-PUT-40",
      quantity: 7,
    });

    // Simulate a page refresh. Note that `setState` itself triggers a persist
    // write, so clearing memory also clears storage — which a real reload does
    // not do. The stored value is put back first so this models a refresh
    // rather than a "clear list" tap.
    useEnquiryStore.setState({ lines: [] });
    localStorage.setItem("shree-luxmi-enquiry-v2", raw!);
    await useEnquiryStore.persist.rehydrate();

    const restored = useEnquiryStore.getState().lines;
    expect(restored).toHaveLength(2);
    expect(restored[0]!.quantity).toBe(7);
    expect(restored[1]!.sku).toBe("PLB-AST-CPVC-15");
  });
});
