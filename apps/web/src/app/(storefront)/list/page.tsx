"use client";

import Link from "next/link";
import { ClipboardList, FileText, PackagePlus, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Button, Card, Input, Textarea } from "@/components/ui";
import { QuantityStepper } from "@/components/storefront/catalog";
import { DeliveryResult } from "@/components/storefront/delivery-result";
import { QuoteRequestSuccess } from "@/components/storefront/quote-success";
import { useEnquiryStore, enquiryItemCount } from "@/stores/enquiry-store";
import { useCheckDelivery, useSubmitQuoteRequest } from "@/hooks";
import { enquiryReference, whatsappQuoteUrl, type QuoteRequest } from "@/lib/quote";
import { userMessage } from "@/lib/api-error";
import { SHOP } from "@/config/shop";
import type { QuoteRequestInput, QuoteRequestResult } from "@/lib/types";

const PINCODE_RE = /^[1-9][0-9]{5}$/;
const UNITS = ["PIECE", "PACKET", "BOX", "KILOGRAM", "GRAM", "METRE", "FOOT", "LITRE", "ROLL", "SET", "BUNDLE", "BAG"];

/**
 * The Quote Builder — the page version of the enquiry list, and the one real
 * submission path on the site. There is still nothing to check out: the
 * customer's list plus their details go to the shop as a quote request, and
 * the shop calls back with a rate. WhatsApp stays available at every turn —
 * before submitting, and as the guaranteed fallback if the request fails —
 * because this form must never leave a customer stuck with no way through.
 */
export default function ListPage() {
  const lines = useEnquiryStore((s) => s.lines);
  const ready = useEnquiryStore((s) => s.ready);
  const setQuantity = useEnquiryStore((s) => s.setQuantity);
  const remove = useEnquiryStore((s) => s.remove);
  const add = useEnquiryStore((s) => s.add);
  const update = useEnquiryStore((s) => s.update);
  const clear = useEnquiryStore((s) => s.clear);

  // Avoid rendering list contents until localStorage has been read, otherwise
  // the first paint shows "empty" and then flickers into the real list.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  // Lets a customer with an empty list still open the form to type a
  // free-text requirement — see the empty state below.
  const [showEmptyCartForm, setShowEmptyCartForm] = useState(false);

  const [leadName, setLeadName] = useState("");
  const [leadPhone, setLeadPhone] = useState("");
  const [leadEmail, setLeadEmail] = useState("");
  const [siteAddress, setSiteAddress] = useState("");
  const [pincode, setPincode] = useState("");
  const [notes, setNotes] = useState("");
  const [fulfilment, setFulfilment] = useState<"DELIVERY" | "PICKUP">("DELIVERY");
  const [landmark, setLandmark] = useState("");
  const [preferredTime, setPreferredTime] = useState("");
  const [gstin, setGstin] = useState("");
  const [customName, setCustomName] = useState("");
  const [customQty, setCustomQty] = useState("1");
  const [customUnit, setCustomUnit] = useState("PIECE");
  const [customBrand, setCustomBrand] = useState("");
  const [customSize, setCustomSize] = useState("");
  const [customNotes, setCustomNotes] = useState("");
  const [materialList, setMaterialList] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const [reference] = useState(() => enquiryReference());
  const [submitted, setSubmitted] = useState<{
    result: QuoteRequestResult;
    waRequest: QuoteRequest;
  } | null>(null);

  const deliveryCheck = useCheckDelivery();
  const submitQuote = useSubmitQuoteRequest();

  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("custom");
    if (requested) {
      setShowEmptyCartForm(true);
      setCustomName(requested);
    }
  }, []);

  function addCustomItem() {
    const name = customName.trim();
    const quantity = Number(customQty);
    if (!name || !Number.isFinite(quantity) || quantity <= 0) return;
    add({
      variantId: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      productName: name,
      productSlug: "",
      variantName: [customSize.trim(), customBrand.trim()].filter(Boolean).join(" · "),
      sku: "",
      unit: customUnit,
      unitLabel: customUnit,
      isCustom: true,
      preferredBrand: customBrand.trim(),
      size: customSize.trim(),
      notes: customNotes.trim(),
    }, quantity);
    setCustomName(""); setCustomQty("1"); setCustomBrand(""); setCustomSize(""); setCustomNotes("");
  }

  function onPincodeBlur() {
    const trimmed = pincode.trim();
    if (PINCODE_RE.test(trimmed)) {
      deliveryCheck.mutate(trimmed);
    } else {
      deliveryCheck.reset();
    }
  }

  function buildWaRequest(referenceOverride?: string): QuoteRequest {
    const contactNote = [
      leadName.trim() && `Name: ${leadName.trim()}`,
      leadPhone.trim() && `Phone: ${leadPhone.trim()}`,
      leadEmail.trim() && `Email: ${leadEmail.trim()}`,
      siteAddress.trim() &&
        `Delivery address: ${siteAddress.trim()}${pincode.trim() ? `, ${pincode.trim()}` : ""}`,
      `Fulfilment: ${fulfilment === "DELIVERY" ? "Home / site delivery" : "Store pickup"}`,
      landmark.trim() && `Landmark: ${landmark.trim()}`,
      preferredTime.trim() && `Preferred time: ${preferredTime.trim()}`,
      gstin.trim() && `GSTIN: ${gstin.trim().toUpperCase()}`,
      notes.trim() && `Additional requirements: ${notes.trim()}`,
      materialList.trim() && `Original material list:\n${materialList.trim()}`,
    ]
      .filter(Boolean)
      .join("\n");

    return {
      lines: lines.map((l) => ({
        productName: l.productName,
        sku: l.sku,
        quantity: l.quantity,
        unit: l.unit,
        variantName: [l.size, l.preferredBrand && `Brand: ${l.preferredBrand}`, l.notes && `Note: ${l.notes}`].filter(Boolean).join(" | ") || l.variantName,
      })),
      note: contactNote,
      source: "website quote builder",
      reference: referenceOverride ?? reference,
    };
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!leadName.trim() || !leadPhone.trim() || !siteAddress.trim()) {
      setFormError("Please fill in your name, phone and delivery address.");
      return;
    }
    if (lines.length === 0 && !notes.trim() && !materialList.trim()) {
      setFormError("Add at least one item, or describe what you need below.");
      return;
    }

    const items: QuoteRequestInput["items"] =
      lines.length > 0
        ? lines.map((l) => ({
            ...(!l.isCustom ? { variantId: l.variantId } : {}),
            description: l.variantName ? `${l.productName} — ${l.variantName}` : l.productName,
            ...(l.notes || l.size || l.preferredBrand ? { description: `${l.productName}${l.size ? ` — Size: ${l.size}` : ""}${l.preferredBrand ? ` — Brand: ${l.preferredBrand}` : ""}${l.notes ? ` — Note: ${l.notes}` : ""}` } : {}),
            quantity: l.quantity,
            unit: l.unit,
          }))
        : [{ description: notes.trim(), quantity: 1 }];

    const input: QuoteRequestInput = {
      leadName: leadName.trim(),
      leadPhone: leadPhone.trim(),
      leadEmail: leadEmail.trim() || undefined,
      siteAddress: siteAddress.trim(),
      pincode: pincode.trim() || undefined,
      notes: [
        `Fulfilment: ${fulfilment === "DELIVERY" ? "Home / site delivery" : "Store pickup"}`,
        landmark.trim() && `Landmark: ${landmark.trim()}`,
        preferredTime.trim() && `Preferred time: ${preferredTime.trim()}`,
        gstin.trim() && `GSTIN: ${gstin.trim().toUpperCase()}`,
        notes.trim(),
        materialList.trim() && `Original material list:\n${materialList.trim()}`,
      ].filter(Boolean).join("\n") || undefined,
      items,
    };

    // Snapshot before submit: on success the enquiry store is cleared, and the
    // success view still needs the same items/details for the WhatsApp link.
    const waRequest = buildWaRequest();

    try {
      const result = await submitQuote.mutateAsync(input);
      setSubmitted({ result, waRequest: { ...waRequest, reference: result.quotationNumber } });
      clear(); // only after success — a failed request must not lose the list
    } catch {
      // Surfaced below via submitQuote.isError; the form and list stay intact.
    }
  }

  if (!mounted || !ready) {
    return (
      <div className="container-page py-16">
        <div className="h-8 w-48 animate-pulse rounded bg-muted" />
        <div className="mt-6 h-64 animate-pulse rounded-[--radius-lg] bg-muted" />
      </div>
    );
  }

  if (submitted) {
    return (
      <div className="container-page py-16 sm:py-24">
        <QuoteRequestSuccess
          quotationNumber={submitted.result.quotationNumber}
          whatsappHref={whatsappQuoteUrl(submitted.waRequest)}
          heading="ORDER REQUEST RECEIVED"
          body="Our team will review product availability and confirm final pricing, GST and delivery details with you."
          secondaryAction={
            <Link
              href="/products"
              className="mt-6 text-sm text-muted-foreground underline-offset-4 hover:text-accent hover:underline"
            >
              Continue browsing
            </Link>
          }
        />
      </div>
    );
  }

  const showEmptyState = lines.length === 0 && !showEmptyCartForm;

  if (showEmptyState) {
    return (
      <div className="container-page py-24">
        <div className="mx-auto flex max-w-md flex-col items-center gap-4 text-center">
          <ClipboardList className="size-12 text-muted-foreground" aria-hidden />
          <h1 className="font-display text-2xl font-semibold">Your quote list is empty</h1>
          <p className="text-sm text-muted-foreground">
            Add the items you need, then submit them here for a quote — or send us a photo of
            your estimate or BOQ instead.
          </p>
          <div className="mt-1 flex flex-wrap items-center justify-center gap-3">
            <Link href="/products">
              <Button>Browse products</Button>
            </Link>
            <button
              type="button"
              onClick={() => setShowEmptyCartForm(true)}
              className="text-sm text-muted-foreground underline-offset-4 hover:text-accent hover:underline"
            >
              Describe what you need instead
            </button>
          </div>
        </div>
      </div>
    );
  }

  const count = enquiryItemCount(lines);

  return (
    <div className="container-page py-12">
      <header className="rounded-[--radius-lg] border border-border bg-surface-sunken p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="font-display text-xs font-bold uppercase tracking-[0.16em] text-accent-text">
              Quote builder
            </p>
            <h1 className="mt-1.5 font-display text-display-sm font-bold">YOUR QUOTE</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {lines.length > 0
                ? `${count} ${count === 1 ? "item" : "items"} · To: ${SHOP.name}`
                : `To: ${SHOP.name}`}
            </p>
          </div>

          {lines.length > 0 && (
            <div className="text-left sm:text-right">
              <p className="font-mono text-2xs uppercase tracking-[0.14em] text-muted-foreground">
                Reference
              </p>
              <p className="mt-0.5 font-mono text-sm font-semibold">{reference}</p>
              <button
                type="button"
                onClick={clear}
                className="mt-3 text-xs text-muted-foreground underline-offset-4 hover:text-[--color-danger] hover:underline"
              >
                Clear list
              </button>
            </div>
          )}
        </div>
      </header>

      <form onSubmit={handleSubmit} className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <div className="space-y-8">
          <Card className="p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-subtle text-accent-text"><PackagePlus className="size-5" /></span>
              <div><h2 className="font-display text-lg font-semibold">Add a custom item</h2><p className="mt-1 text-xs text-muted-foreground">For anything not listed in the catalogue. Only the product name and quantity are required.</p></div>
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <Input label="Product name" value={customName} onChange={(e) => setCustomName(e.target.value)} placeholder="e.g. Heavy-duty door hinge" />
              <Input label="Preferred brand (optional)" value={customBrand} onChange={(e) => setCustomBrand(e.target.value)} placeholder="e.g. Godrej" />
              <Input label="Size / dimensions (optional)" value={customSize} onChange={(e) => setCustomSize(e.target.value)} placeholder='e.g. 4 inch, 20 mm' />
              <div className="grid grid-cols-[1fr_1.4fr] gap-2">
                <Input label="Quantity" type="number" min="0.001" step="0.001" value={customQty} onChange={(e) => setCustomQty(e.target.value)} />
                <label className="grid gap-1.5 text-sm font-medium">Unit<select value={customUnit} onChange={(e) => setCustomUnit(e.target.value)} className="h-10 rounded-[--radius-sm] border border-border bg-surface px-3 text-sm">{UNITS.map((u) => <option key={u}>{u}</option>)}</select></label>
              </div>
            </div>
            <Textarea className="mt-3" label="Item instructions (optional)" rows={2} value={customNotes} onChange={(e) => setCustomNotes(e.target.value)} placeholder="Material, colour, use case or any detail that helps us source it" />
            <Button type="button" variant="outline" className="mt-4" onClick={addCustomItem} disabled={!customName.trim()}><PackagePlus /> Add custom item</Button>
          </Card>

          <Card className="p-5 sm:p-6">
            <div className="flex items-start gap-3"><FileText className="mt-0.5 size-5 text-accent-text" /><div><h2 className="font-display text-lg font-semibold">Order by material list</h2><p className="mt-1 text-xs text-muted-foreground">Paste a list from WhatsApp or type it exactly as you received it. We preserve the original text for our team to review.</p></div></div>
            <Textarea className="mt-4" label="Material list" rows={6} value={materialList} onChange={(e) => setMaterialList(e.target.value)} placeholder={"10 PVC pipes, 1 inch\n20 elbows, half inch\n5 kg screws\n2 Fevicol bottles, 1 litre"} />
          </Card>

          {lines.length > 0 && (
            <Card className="divide-y divide-border p-0">
              {lines.map((line) => (
                <div key={line.variantId} className="flex flex-wrap items-start gap-4 p-5">
                  <div className="min-w-0 flex-1">
                    {line.isCustom ? <p className="font-medium">{line.productName} <span className="ml-1 rounded bg-accent-subtle px-1.5 py-0.5 text-2xs font-bold text-accent-text">CUSTOM</span></p> : <Link href={`/products/${line.productSlug}`} className="font-medium hover:text-accent">{line.productName}</Link>}
                    {line.variantName && (
                      <p className="mt-0.5 text-sm text-muted-foreground">{line.variantName}</p>
                    )}
                    {line.sku && (
                      <p className="mt-0.5 font-mono text-2xs text-muted-foreground">{line.sku}</p>
                    )}

                    <div className="mt-3 flex flex-wrap items-center gap-4">
                      <QuantityStepper
                        value={line.quantity}
                        onChange={(q) => setQuantity(line.variantId, q)}
                        min={1}
                        unit={line.unit}
                      />
                      <button
                        type="button"
                        onClick={() => remove(line.variantId)}
                        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-[--color-danger]"
                      >
                        <Trash2 className="size-3.5" aria-hidden />
                        Remove
                      </button>
                    </div>
                    <div className="mt-3 grid gap-2 sm:grid-cols-[150px_1fr]">
                      <label className="grid gap-1 text-2xs font-medium text-muted-foreground">Unit<select value={line.unit} onChange={(e) => update(line.variantId, { unit: e.target.value })} className="h-9 rounded-[--radius-sm] border border-border bg-surface px-2 text-xs text-foreground">{UNITS.map((u) => <option key={u}>{u}</option>)}</select></label>
                      <label className="grid gap-1 text-2xs font-medium text-muted-foreground">Item note<input value={line.notes ?? ""} onChange={(e) => update(line.variantId, { notes: e.target.value })} placeholder="Size, colour, duty or use" className="h-9 rounded-[--radius-sm] border border-border bg-surface px-3 text-xs text-foreground" /></label>
                    </div>
                  </div>

                  <div className="text-right">
                    <p className="text-sm font-semibold text-accent-text">Ask for rate</p>
                    <p className="mt-0.5 font-mono text-2xs text-muted-foreground">
                      per {line.unit.toLowerCase()}
                    </p>
                  </div>
                </div>
              ))}
            </Card>
          )}

          <Card className="p-5 sm:p-6">
            <h2 className="font-display text-lg font-semibold">Customer details</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Input
                label="Name"
                value={leadName}
                onChange={(e) => setLeadName(e.target.value)}
                autoComplete="name"
                placeholder="Your name"
                required
              />
              <Input
                label="Phone"
                type="tel"
                value={leadPhone}
                onChange={(e) => setLeadPhone(e.target.value)}
                autoComplete="tel"
                placeholder="98xxx xxxxx"
                required
              />
            </div>
            <Input
              className="mt-4"
              label="Email (optional)"
              type="email"
              value={leadEmail}
              onChange={(e) => setLeadEmail(e.target.value)}
              autoComplete="email"
              placeholder="you@example.com"
            />
          </Card>

          <Card className="p-5 sm:p-6">
            <h2 className="font-display text-lg font-semibold">Fulfilment</h2>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setFulfilment("DELIVERY")} className={`rounded-xl border p-3 text-left text-sm font-bold ${fulfilment === "DELIVERY" ? "border-accent bg-accent-subtle text-accent-text" : "border-border"}`}>Home / site delivery</button>
              <button type="button" onClick={() => setFulfilment("PICKUP")} className={`rounded-xl border p-3 text-left text-sm font-bold ${fulfilment === "PICKUP" ? "border-accent bg-accent-subtle text-accent-text" : "border-border"}`}>Store pickup</button>
            </div>
            <Textarea
              className="mt-4"
              label={fulfilment === "DELIVERY" ? "Delivery address" : "Your address / area"}
              rows={3}
              value={siteAddress}
              onChange={(e) => setSiteAddress(e.target.value)}
              placeholder="Site name, house/shop no., street, area…"
              required
            />
            <div className="mt-4 max-w-xs">
              <Input
                label="Pincode (optional)"
                inputMode="numeric"
                maxLength={6}
                value={pincode}
                onChange={(e) => setPincode(e.target.value.replace(/\D/g, ""))}
                onBlur={onPincodeBlur}
                placeholder="122001"
              />
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2"><Input label="Landmark (optional)" value={landmark} onChange={(e) => setLandmark(e.target.value)} /><Input label="Preferred delivery time (optional)" value={preferredTime} onChange={(e) => setPreferredTime(e.target.value)} placeholder="e.g. Today after 4 pm" /></div>
            <Input className="mt-4" label="GSTIN (optional)" value={gstin} onChange={(e) => setGstin(e.target.value)} placeholder="For business quotations" />
            {deliveryCheck.isPending && (
              <p className="mt-2 text-xs text-muted-foreground">Checking delivery…</p>
            )}
            {deliveryCheck.isError && (
              <p className="mt-2 text-xs text-muted-foreground">
                Couldn't check delivery right now — we'll still review your request.
              </p>
            )}
            {deliveryCheck.isSuccess && deliveryCheck.data && (
              <div className="mt-3">
                <DeliveryResult result={deliveryCheck.data} />
              </div>
            )}
          </Card>

          <Card className="p-5 sm:p-6">
            <h2 className="font-display text-lg font-semibold">Additional requirements</h2>
            <Textarea
              className="mt-4"
              label="Anything else to add?"
              rows={4}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Brand preference, when you need it, more items…"
            />
          </Card>
        </div>

        <div className="lg:sticky lg:top-44 lg:self-start">
          <Card className="p-5">
            <h2 className="font-display text-lg font-semibold">Send this list</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              We reply with the rate, GST and delivery for the whole list. Bulk and contractor
              rates on request.
            </p>

            {formError && (
              <p className="mt-4 rounded-[--radius-sm] border border-[--color-danger]/30 bg-[color-mix(in_oklch,var(--color-danger)_8%,transparent)] px-3.5 py-2.5 text-sm text-[--color-danger]">
                {formError}
              </p>
            )}

            {submitQuote.isError && (
              <div className="mt-4 rounded-[--radius-sm] border border-[--color-danger]/30 bg-[color-mix(in_oklch,var(--color-danger)_8%,transparent)] px-3.5 py-3 text-sm text-[--color-danger]">
                <p>{userMessage(submitQuote.error)}</p>
                <a
                  href={whatsappQuoteUrl(buildWaRequest())}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-block font-medium underline underline-offset-4"
                >
                  WhatsApp us instead →
                </a>
              </div>
            )}

            <Button type="submit" className="mt-5 w-full" disabled={submitQuote.isPending}>
              {submitQuote.isPending ? "Submitting…" : "PLACE ORDER REQUEST →"}
            </Button>

            <p className="mt-4 text-2xs text-muted-foreground">
              Availability, final pricing, GST and delivery charges are confirmed by our store after review. This is an order request, not a paid invoice.
            </p>
          </Card>
        </div>
      </form>
    </div>
  );
}
