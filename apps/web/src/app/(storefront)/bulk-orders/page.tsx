"use client";

import { type FormEvent, useState } from "react";
import { Eyebrow, Button, Card, Input, Textarea } from "@/components/ui";
import { QuoteRequestSuccess } from "@/components/storefront/quote-success";
import { useSubmitQuoteRequest } from "@/hooks";
import { enquiryReference, whatsappQuoteUrl, type QuoteRequest } from "@/lib/quote";
import { userMessage } from "@/lib/api-error";
import type { QuoteRequestInput, QuoteRequestResult } from "@/lib/types";

const AUDIENCE = [
  "Contractors",
  "Builders",
  "Interior designers",
  "Electricians",
  "Plumbers",
  "Fabricators",
  "Businesses",
];

/**
 * Bulk / recurring-order enquiry.
 *
 * Quantities here span wildly different units ("500 bags cement", "2000 sq ft
 * tiles"), so rather than force a single numeric field the requirement is
 * captured as free text and packed into one synthetic line item — the
 * backend's `description` accepts free text with a numeric `quantity`.
 */
export default function BulkOrdersPage() {
  const [leadName, setLeadName] = useState("");
  const [leadPhone, setLeadPhone] = useState("");
  const [company, setCompany] = useState("");
  const [productsRequired, setProductsRequired] = useState("");
  const [estimatedQuantity, setEstimatedQuantity] = useState("");
  const [deliveryLocation, setDeliveryLocation] = useState("");
  const [additionalRequirements, setAdditionalRequirements] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const [reference] = useState(() => enquiryReference());
  const [submitted, setSubmitted] = useState<{
    result: QuoteRequestResult;
    waRequest: QuoteRequest;
  } | null>(null);

  const submitQuote = useSubmitQuoteRequest();

  function buildWaRequest(referenceOverride?: string): QuoteRequest {
    const note = [
      `Name: ${leadName.trim()}`,
      `Phone: ${leadPhone.trim()}`,
      company.trim() && `Company: ${company.trim()}`,
      deliveryLocation.trim() && `Delivery location: ${deliveryLocation.trim()}`,
      estimatedQuantity.trim() && `Estimated quantity: ${estimatedQuantity.trim()}`,
      additionalRequirements.trim() && `Additional requirements: ${additionalRequirements.trim()}`,
    ]
      .filter(Boolean)
      .join("\n");

    return {
      lines: [
        {
          productName: productsRequired.trim() || "Bulk order enquiry",
          quantity: Number.parseFloat(estimatedQuantity) || 1,
        },
      ],
      note,
      source: "website bulk orders",
      reference: referenceOverride ?? reference,
    };
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!leadName.trim() || !leadPhone.trim() || !productsRequired.trim()) {
      setFormError("Please fill in your name, phone and the products you need.");
      return;
    }

    const input: QuoteRequestInput = {
      leadName: leadName.trim(),
      leadPhone: leadPhone.trim(),
      siteAddress: deliveryLocation.trim() || "Not specified",
      company: company.trim() || undefined,
      isBulkEnquiry: true,
      notes: additionalRequirements.trim() || undefined,
      items: [
        {
          description: productsRequired.trim(),
          quantity: Number.parseFloat(estimatedQuantity) || 1,
        },
      ],
    };

    const waRequest = buildWaRequest();

    try {
      const result = await submitQuote.mutateAsync(input);
      setSubmitted({ result, waRequest: { ...waRequest, reference: result.quotationNumber } });
    } catch {
      // Surfaced below via submitQuote.isError; the form stays intact.
    }
  }

  if (submitted) {
    return (
      <div className="container-page py-16 sm:py-24">
        <QuoteRequestSuccess
          quotationNumber={submitted.result.quotationNumber}
          whatsappHref={whatsappQuoteUrl(submitted.waRequest)}
          heading="ENQUIRY RECEIVED"
          body="We'll review your bulk requirement and get back to you with competitive pricing shortly."
        />
      </div>
    );
  }

  return (
    <div className="py-16 sm:py-24">
      <div className="container-page">
        <div className="max-w-2xl">
          <Eyebrow>Bulk orders</Eyebrow>
          <h1 className="mt-5 font-display text-display-md font-bold">
            BUILDING
            <br />
            SOMETHING BIG?
          </h1>
          <p className="mt-5 max-w-lg text-base leading-relaxed text-muted-foreground">
            Get competitive pricing for bulk hardware, construction supplies and recurring
            requirements.
          </p>
          <p className="mt-5 flex flex-wrap gap-x-2 gap-y-1 text-sm text-muted-foreground">
            {AUDIENCE.map((a, i) => (
              <span key={a}>
                {a}
                {i < AUDIENCE.length - 1 && " ·"}
              </span>
            ))}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-12 max-w-2xl">
          <Card className="space-y-5 p-5 sm:p-8">
            <div className="grid gap-4 sm:grid-cols-2">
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
              label="Company (optional)"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              autoComplete="organization"
              placeholder="Firm / site name"
            />

            <Textarea
              label="Products required"
              rows={4}
              value={productsRequired}
              onChange={(e) => setProductsRequired(e.target.value)}
              placeholder={"e.g.\n500 bags cement\n2000 sq ft tiles\nUPVC pipes — 4 inch"}
              required
            />

            <Input
              label="Estimated quantity (optional)"
              value={estimatedQuantity}
              onChange={(e) => setEstimatedQuantity(e.target.value)}
              placeholder='e.g. "500 bags, 2000 sq ft" or a number'
            />

            <Input
              label="Delivery location"
              value={deliveryLocation}
              onChange={(e) => setDeliveryLocation(e.target.value)}
              placeholder="Site address or area"
            />

            <Textarea
              label="Additional requirements (optional)"
              rows={3}
              value={additionalRequirements}
              onChange={(e) => setAdditionalRequirements(e.target.value)}
              placeholder="Timeline, GST billing, brand preference…"
            />

            {formError && (
              <p className="rounded-[--radius-sm] border border-[--color-danger]/30 bg-[color-mix(in_oklch,var(--color-danger)_8%,transparent)] px-3.5 py-2.5 text-sm text-[--color-danger]">
                {formError}
              </p>
            )}

            {submitQuote.isError && (
              <div className="rounded-[--radius-sm] border border-[--color-danger]/30 bg-[color-mix(in_oklch,var(--color-danger)_8%,transparent)] px-3.5 py-3 text-sm text-[--color-danger]">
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

            <Button type="submit" size="lg" className="w-full" disabled={submitQuote.isPending}>
              {submitQuote.isPending ? "Submitting…" : "SUBMIT ENQUIRY →"}
            </Button>
          </Card>
        </form>
      </div>
    </div>
  );
}
