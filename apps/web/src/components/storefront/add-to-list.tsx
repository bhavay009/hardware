"use client";

import { useState } from "react";
import { Check, Plus } from "lucide-react";
import { Button } from "@/components/ui";
import { useEnquiryStore } from "@/stores/enquiry-store";
import { useUiStore } from "@/stores/ui-store";

/**
 * "Add to list" — what "Add to cart" became.
 *
 * There is no account and no online payment here, so an item is not being
 * *bought*; it is being collected into a list the customer sends to the shop for
 * a rate. The write is local and synchronous: no request, no spinner, no error
 * state, and nothing to sign in for.
 */
export function AddToListButton({
  line,
  quantity = 1,
  disabled,
  className,
  size = "md",
  label = "+ Add to Quote",
  hideIcon = false,
}: {
  line: {
    variantId: string;
    productName: string;
    productSlug: string;
    variantName: string;
    sku: string;
    unit: string;
    unitLabel: string | null;
  } | null;
  quantity?: number;
  disabled?: boolean;
  className?: string;
  size?: "sm" | "md" | "lg";
  label?: string;
  /** Suppress the leading Plus icon — for labels that already carry their own
      leading "+" or a trailing arrow, so the mark isn't shown twice. */
  hideIcon?: boolean;
}) {
  const add = useEnquiryStore((s) => s.add);
  const openList = useUiStore((s) => s.setCartOpen);
  const [justAdded, setJustAdded] = useState(false);

  function handleClick() {
    if (!line) return;
    add(line, quantity);
    setJustAdded(true);
    // Open the drawer so the list is visibly building up — the feedback that
    // replaces a page navigation.
    openList(true);
    setTimeout(() => setJustAdded(false), 1600);
  }

  return (
    <div className={className}>
      <Button
        size={size}
        onClick={handleClick}
        disabled={disabled || !line}
        className="w-full"
      >
        {justAdded ? (
          <>
            <Check aria-hidden />
            Added
          </>
        ) : (
          <>
            {!hideIcon && <Plus aria-hidden />}
            {label}
          </>
        )}
      </Button>
    </div>
  );
}
