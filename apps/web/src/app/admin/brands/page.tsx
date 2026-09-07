"use client";

import { useState, type FormEvent } from "react";
import { Star, Trash2 } from "lucide-react";
import { Badge, Button, Input } from "@/components/ui";
import { DataTable, TableEmpty, TableSkeleton, Td, Th } from "@/components/admin/table";
import { useAdminBrands, useCreateBrand, useDeleteBrand, useUpdateBrand } from "@/hooks/admin";
import { userMessage } from "@/lib/api-error";
import { cn } from "@/lib/utils";

/** Brands shown in the storefront's "Brands we work with" strip and product filters. */
export default function BrandsPage() {
  const { data, isLoading, error } = useAdminBrands();
  const create = useCreateBrand();
  const update = useUpdateBrand();
  const remove = useDeleteBrand();

  const [name, setName] = useState("");
  const [website, setWebsite] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  function handleAdd(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!name.trim()) {
      setFormError("Brand name is required.");
      return;
    }
    create.mutate(
      { name: name.trim(), website: website.trim() || undefined },
      {
        onSuccess: () => {
          setName("");
          setWebsite("");
        },
        onError: (err) => setFormError(userMessage(err)),
      },
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-xl font-semibold">Brands</h1>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Brands carried on your shelves — shown on the homepage and used as a product filter.
        </p>
      </div>

      <form
        onSubmit={handleAdd}
        className="flex flex-wrap items-end gap-3 rounded-[--radius-lg] border border-border bg-surface p-4"
      >
        <div className="w-56">
          <Input label="Brand name" placeholder="Astral" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="w-64">
          <Input
            label="Website (optional)"
            placeholder="https://astralpipes.com"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
          />
        </div>
        <Button type="submit" disabled={create.isPending || !name.trim()}>
          {create.isPending ? "Adding…" : "Add brand"}
        </Button>
        {formError && <p className="w-full text-xs text-[--color-danger]">{formError}</p>}
      </form>

      <DataTable>
        <thead>
          <tr>
            <Th>Brand</Th>
            <Th>Slug</Th>
            <Th>Featured</Th>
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
            <TableEmpty colSpan={5} message="No brands yet — add one above." />
          ) : (
            data.data.map((b) => (
              <tr key={b.id} className="transition-colors hover:bg-muted/40">
                <Td>{b.name}</Td>
                <Td mono className="text-muted-foreground">{b.slug}</Td>
                <Td>
                  <button
                    type="button"
                    onClick={() => update.mutate({ id: b.id, isFeatured: !b.isFeatured })}
                    aria-label={b.isFeatured ? "Unfeature" : "Feature"}
                    className="grid size-8 place-items-center rounded-[--radius-sm] hover:bg-muted"
                  >
                    <Star
                      className={cn("size-3.5", b.isFeatured ? "fill-accent text-accent" : "text-muted-foreground")}
                    />
                  </button>
                </Td>
                <Td>
                  <button
                    type="button"
                    onClick={() => update.mutate({ id: b.id, isActive: !b.isActive })}
                    className="inline-flex"
                  >
                    <Badge variant={b.isActive ? "accent" : "default"} size="sm">
                      {b.isActive ? "Active" : "Hidden"}
                    </Badge>
                  </button>
                </Td>
                <Td className="text-right">
                  <button
                    type="button"
                    onClick={() => remove.mutate(b.id)}
                    aria-label={`Remove ${b.name}`}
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
