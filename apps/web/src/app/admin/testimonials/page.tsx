"use client";

import { useState, type FormEvent } from "react";
import { Star, Trash2 } from "lucide-react";
import { Badge, Button, Input, Textarea } from "@/components/ui";
import { TableEmpty } from "@/components/admin/table";
import {
  useAdminTestimonials,
  useCreateTestimonial,
  useDeleteTestimonial,
  useUpdateTestimonial,
} from "@/hooks/admin";
import { userMessage } from "@/lib/api-error";
import { cn } from "@/lib/utils";

/**
 * Customer testimonials shown on the homepage Reviews section.
 *
 * Starts empty on purpose — a live storefront must never display invented
 * customer quotes. Every row here is something a real customer said.
 */
export default function TestimonialsPage() {
  const { data, isLoading, error } = useAdminTestimonials();
  const create = useCreateTestimonial();
  const update = useUpdateTestimonial();
  const remove = useDeleteTestimonial();

  const [quote, setQuote] = useState("");
  const [authorName, setAuthorName] = useState("");
  const [authorRole, setAuthorRole] = useState("");
  const [authorCompany, setAuthorCompany] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  function handleAdd(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!quote.trim() || !authorName.trim()) {
      setFormError("A quote and the customer's name are required.");
      return;
    }
    create.mutate(
      {
        quote: quote.trim(),
        authorName: authorName.trim(),
        authorRole: authorRole.trim() || undefined,
        authorCompany: authorCompany.trim() || undefined,
      },
      {
        onSuccess: () => {
          setQuote("");
          setAuthorName("");
          setAuthorRole("");
          setAuthorCompany("");
        },
        onError: (err) => setFormError(userMessage(err)),
      },
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-xl font-semibold">Testimonials</h1>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Only real customer feedback belongs here — this feeds the homepage Reviews section
          directly.
        </p>
      </div>

      <form
        onSubmit={handleAdd}
        className="space-y-3 rounded-[--radius-lg] border border-border bg-surface p-4"
      >
        <Textarea
          label="Quote"
          placeholder="Everything we needed for the project arrived exactly when promised."
          rows={3}
          value={quote}
          onChange={(e) => setQuote(e.target.value)}
        />
        <div className="flex flex-wrap gap-3">
          <div className="w-48">
            <Input
              label="Customer name"
              placeholder="Rahul S."
              value={authorName}
              onChange={(e) => setAuthorName(e.target.value)}
            />
          </div>
          <div className="w-48">
            <Input
              label="Role (optional)"
              placeholder="Contractor"
              value={authorRole}
              onChange={(e) => setAuthorRole(e.target.value)}
            />
          </div>
          <div className="w-48">
            <Input
              label="Company (optional)"
              placeholder="Gurugram"
              value={authorCompany}
              onChange={(e) => setAuthorCompany(e.target.value)}
            />
          </div>
        </div>
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? "Adding…" : "Add testimonial"}
          </Button>
          {formError && <p className="text-xs text-[--color-danger]">{formError}</p>}
        </div>
      </form>

      <div className="space-y-3">
        {isLoading ? (
          <div className="h-24 animate-pulse rounded-[--radius-lg] bg-muted" />
        ) : error ? (
          <p className="text-sm text-muted-foreground">{userMessage(error)}</p>
        ) : !data || data.data.length === 0 ? (
          <div className="rounded-[--radius-lg] border border-border bg-surface">
            <TableEmpty colSpan={1} message="No testimonials yet — add the first one above." />
          </div>
        ) : (
          data.data.map((t) => (
            <div
              key={t.id}
              className="flex items-start justify-between gap-4 rounded-[--radius-lg] border border-border bg-surface p-4"
            >
              <div className="min-w-0">
                <p className="text-sm leading-relaxed">&ldquo;{t.quote}&rdquo;</p>
                <p className="mt-2 text-xs text-muted-foreground">
                  — {t.authorName}
                  {(t.authorRole || t.authorCompany) &&
                    ` · ${[t.authorRole, t.authorCompany].filter(Boolean).join(", ")}`}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => update.mutate({ id: t.id, isFeatured: !t.isFeatured })}
                  aria-label={t.isFeatured ? "Unfeature" : "Feature"}
                  className="grid size-8 place-items-center rounded-[--radius-sm] hover:bg-muted"
                >
                  <Star
                    className={cn("size-3.5", t.isFeatured ? "fill-accent text-accent" : "text-muted-foreground")}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => update.mutate({ id: t.id, isActive: !t.isActive })}
                  className="inline-flex"
                >
                  <Badge variant={t.isActive ? "accent" : "default"} size="sm">
                    {t.isActive ? "Live" : "Hidden"}
                  </Badge>
                </button>
                <button
                  type="button"
                  onClick={() => remove.mutate(t.id)}
                  aria-label="Delete testimonial"
                  className="grid size-8 place-items-center rounded-[--radius-sm] text-muted-foreground hover:bg-muted hover:text-[--color-danger]"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
