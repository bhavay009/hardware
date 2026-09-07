"use client";

import { useState, type FormEvent } from "react";
import { Trash2 } from "lucide-react";
import { Badge, Button, Input } from "@/components/ui";
import { DataTable, TableEmpty, TableSkeleton, Td, Th } from "@/components/admin/table";
import {
  useAdminDeliveryAreas,
  useCreateDeliveryArea,
  useDeleteDeliveryArea,
  useUpdateDeliveryArea,
} from "@/hooks/admin";
import { userMessage } from "@/lib/api-error";
import { formatPaise } from "@/lib/utils";

/**
 * Serviceable pincodes for the storefront delivery checker.
 *
 * Deliberately starts empty and stays empty until a real pincode is added here
 * — the storefront must never claim delivery availability that hasn't actually
 * been configured.
 */
export default function DeliveryAreasPage() {
  const { data, isLoading, error } = useAdminDeliveryAreas();
  const create = useCreateDeliveryArea();
  const update = useUpdateDeliveryArea();
  const remove = useDeleteDeliveryArea();

  const [pincode, setPincode] = useState("");
  const [label, setLabel] = useState("");
  const [charge, setCharge] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  function handleAdd(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!/^[1-9][0-9]{5}$/.test(pincode)) {
      setFormError("Enter a valid 6-digit pincode.");
      return;
    }
    create.mutate(
      {
        pincode,
        label: label.trim() || undefined,
        deliveryChargePaise: charge ? Math.round(Number(charge) * 100) : 0,
      },
      {
        onSuccess: () => {
          setPincode("");
          setLabel("");
          setCharge("");
        },
        onError: (err) => setFormError(userMessage(err)),
      },
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-xl font-semibold">Delivery areas</h1>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Pincodes here are what the storefront&apos;s delivery checker answers against. Nothing is
          added by default — add every area you actually serve.
        </p>
      </div>

      <form
        onSubmit={handleAdd}
        className="flex flex-wrap items-end gap-3 rounded-[--radius-lg] border border-border bg-surface p-4"
      >
        <div className="w-32">
          <Input
            label="Pincode"
            placeholder="122001"
            inputMode="numeric"
            maxLength={6}
            value={pincode}
            onChange={(e) => setPincode(e.target.value.replace(/\D/g, ""))}
          />
        </div>
        <div className="w-48">
          <Input
            label="Area label (optional)"
            placeholder="e.g. Sector 14"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        </div>
        <div className="w-36">
          <Input
            label="Delivery charge (₹)"
            placeholder="0"
            inputMode="decimal"
            value={charge}
            onChange={(e) => setCharge(e.target.value)}
          />
        </div>
        <Button type="submit" disabled={create.isPending || !pincode}>
          {create.isPending ? "Adding…" : "Add pincode"}
        </Button>
        {formError && <p className="w-full text-xs text-[--color-danger]">{formError}</p>}
      </form>

      <DataTable>
        <thead>
          <tr>
            <Th>Pincode</Th>
            <Th>Label</Th>
            <Th numeric>Delivery charge</Th>
            <Th>Status</Th>
            <Th>{null}</Th>
          </tr>
        </thead>
        <tbody>
          {isLoading ? (
            <TableSkeleton cols={5} />
          ) : error ? (
            <TableEmpty colSpan={5} message={userMessage(error)} />
          ) : !data || data.data.length === 0 ? (
            <TableEmpty colSpan={5} message="No delivery areas configured yet — add a pincode above." />
          ) : (
            data.data.map((area) => (
              <tr key={area.id} className="transition-colors hover:bg-muted/40">
                <Td mono>{area.pincode}</Td>
                <Td className="text-muted-foreground">{area.label ?? "—"}</Td>
                <Td numeric>
                  {area.deliveryChargePaise > 0 ? formatPaise(area.deliveryChargePaise) : "Free"}
                </Td>
                <Td>
                  <button
                    type="button"
                    onClick={() => update.mutate({ id: area.id, isActive: !area.isActive })}
                    className="inline-flex"
                  >
                    <Badge variant={area.isActive ? "accent" : "default"} size="sm">
                      {area.isActive ? "Active" : "Disabled"}
                    </Badge>
                  </button>
                </Td>
                <Td className="text-right">
                  <button
                    type="button"
                    onClick={() => remove.mutate(area.id)}
                    aria-label={`Remove ${area.pincode}`}
                    className="grid size-8 place-items-center rounded-[--radius-sm] text-muted-foreground hover:bg-muted hover:text-[--color-danger]"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </Td>
              </tr>
            ))
          )}
        </tbody>
      </DataTable>
    </div>
  );
}
