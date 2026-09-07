"use client";

import { type FormEvent, useState } from "react";
import { Truck } from "lucide-react";
import { Button, Eyebrow, Input } from "@/components/ui";
import { DeliveryResult } from "@/components/storefront/delivery-result";
import { useCheckDelivery } from "@/hooks";

const PINCODE_RE = /^[1-9][0-9]{5}$/;

/**
 * Standalone delivery checker.
 *
 * The `DeliveryArea` table starts empty, so every pincode will correctly show
 * "unavailable" until the shop owner configures real serviceable areas in the
 * admin panel — this page never claims coverage that doesn't exist yet, and
 * the "unavailable" state always points to a WhatsApp/call fallback rather
 * than being a dead end.
 */
export default function DeliveryPage() {
  const [pincode, setPincode] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);
  const deliveryCheck = useCheckDelivery();

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = pincode.trim();
    if (!PINCODE_RE.test(trimmed)) {
      setValidationError("Enter a valid 6-digit pincode.");
      return;
    }
    setValidationError(null);
    deliveryCheck.mutate(trimmed);
  }

  return (
    <div className="container-page py-16 sm:py-24">
      <div className="mx-auto max-w-lg text-center">
        <div className="flex justify-center">
          <Eyebrow>Delivery</Eyebrow>
        </div>
        <h1 className="mt-5 font-display text-display-sm font-bold">
          FROM OUR STORE
          <br />
          TO YOUR DOOR.
        </h1>
        <p className="mt-4 text-base text-muted-foreground">
          Check whether we deliver to your location.
        </p>

        <form onSubmit={handleSubmit} className="mt-9 flex flex-col items-stretch gap-3 sm:flex-row">
          <Input
            aria-label="Pincode"
            inputMode="numeric"
            maxLength={6}
            value={pincode}
            onChange={(e) => setPincode(e.target.value.replace(/\D/g, ""))}
            placeholder="Enter your pincode"
            className="text-center sm:text-left"
          />
          <Button type="submit" disabled={deliveryCheck.isPending} className="shrink-0">
            <Truck aria-hidden />
            {deliveryCheck.isPending ? "Checking…" : "Check Delivery →"}
          </Button>
        </form>

        {validationError && (
          <p className="mt-3 text-sm text-[--color-danger]">{validationError}</p>
        )}

        {deliveryCheck.isError && (
          <p className="mt-5 text-sm text-muted-foreground">
            Couldn't check delivery right now. Please try again, or message us on WhatsApp to
            confirm.
          </p>
        )}

        {deliveryCheck.isSuccess && deliveryCheck.data && (
          <div className="mt-6 text-left">
            <DeliveryResult result={deliveryCheck.data} />
          </div>
        )}
      </div>
    </div>
  );
}
