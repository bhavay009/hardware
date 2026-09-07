"use client";

import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { Badge, Button, Card } from "@/components/ui";
import { DataTable, TableEmpty, TableSkeleton, Td, Th } from "@/components/admin/table";
import { api, apiFetch } from "@/lib/api-client";
import { userMessage } from "@/lib/api-error";
import { formatPaise } from "@/lib/utils";

/**
 * BOQ intake and review.
 *
 * The review table is the safety gate for the whole feature: a quotation stays
 * `AI_REVIEW_PENDING` until every low-confidence line has been confirmed by a
 * person. Flagged lines are sorted to the top, because the reviewer's job is to
 * resolve exceptions, not to read 200 rows the matcher already got right.
 */

interface MatchedLine {
  lineIndex: number;
  description: string;
  specification: string | null;
  quantity: number;
  unit: string;
  variantId: string | null;
  sku: string | null;
  matchedName: string | null;
  unitPrice: number | null;
  confidence: number;
  reason: string;
  needsReview: boolean;
}

interface BoqResponse {
  documentUploadId: string;
  extracted: { documentType: string; projectName: string | null; notes: string | null };
  matches: MatchedLine[];
  quotation: {
    id: string; quotationNumber: string; status: string;
    subtotal: number; taxAmount: number; totalAmount: number; itemCount: number;
  } | null;
  needsReview: number;
  message?: string;
}

interface QuotationSummary {
  id: string; quotationNumber: string; status: string;
  projectName: string | null; leadName: string | null;
  totalAmount: number; createdAt: string; sourceType: string;
  _count: { items: number };
}

const STATUS_TONE: Record<string, "default" | "accent" | "success" | "outline"> = {
  DRAFT: "outline",
  AI_REVIEW_PENDING: "accent",
  SENT: "accent",
  ACCEPTED: "success",
  REJECTED: "default",
  EXPIRED: "default",
  CONVERTED: "success",
};

export default function QuotationsPage() {
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<BoqResponse | null>(null);

  const list = useQuery({
    queryKey: ["quotations"],
    queryFn: () => api.get<{ data: QuotationSummary[] }>("/quotations"),
  });

  const upload = useMutation({
    mutationFn: async (file: File) => {
      // Raw bytes, not multipart — the API takes the file body directly with the
      // filename in a header, so there is no parser dependency on either side.
      const buffer = await file.arrayBuffer();
      return apiFetch<BoqResponse>("/ai/boq", {
        method: "POST",
        rawBody: buffer,
        headers: { "content-type": file.type, "x-file-name": file.name },
      });
    },
    onSuccess: (data) => {
      setResult(data);
      void qc.invalidateQueries({ queryKey: ["quotations"] });
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-xl font-semibold">Quotations</h1>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Upload a BOQ, tender or Excel sheet. Extracted lines are matched to your SKUs with a
          confidence score — anything uncertain is flagged for you before the quotation can be sent.
        </p>
      </div>

      <Card className="p-6">
        <input
          ref={inputRef}
          type="file"
          accept=".pdf,.xlsx,.xls,.csv,.txt"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) upload.mutate(file);
          }}
        />

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={upload.isPending}
          className="grid w-full place-items-center rounded-[--radius-md] border border-dashed border-border py-12 transition-colors hover:border-accent disabled:opacity-60"
        >
          {upload.isPending ? (
            <>
              <Loader2 className="size-7 animate-spin text-accent" />
              <span className="mt-3 text-sm font-medium">Reading the document…</span>
              <span className="mt-1 text-2xs text-muted-foreground">
                Extraction then SKU matching — a long tender can take a minute
              </span>
            </>
          ) : (
            <>
              <Upload className="size-7 text-muted-foreground" aria-hidden />
              <span className="mt-3 text-sm font-medium">Upload a BOQ, tender or price request</span>
              <span className="mt-1 text-2xs text-muted-foreground">PDF, Excel or CSV</span>
            </>
          )}
        </button>

        {upload.error && (
          <p role="alert" className="mt-3 text-xs text-[--color-danger]">{userMessage(upload.error)}</p>
        )}
      </Card>

      {result && <ReviewPanel result={result} onConfirmed={() => qc.invalidateQueries({ queryKey: ["quotations"] })} />}

      <section>
        <h2 className="mb-3 font-display text-sm font-semibold">All quotations</h2>
        <DataTable>
          <thead>
            <tr>
              <Th>Number</Th>
              <Th>Project / lead</Th>
              <Th>Source</Th>
              <Th numeric>Lines</Th>
              <Th numeric>Total</Th>
              <Th>Status</Th>
            </tr>
          </thead>
          <tbody>
            {list.isLoading ? (
              <TableSkeleton cols={6} />
            ) : !list.data || list.data.data.length === 0 ? (
              <TableEmpty colSpan={6} message="No quotations yet. Upload a BOQ to create one." />
            ) : (
              list.data.data.map((q) => (
                <tr key={q.id} className="transition-colors hover:bg-muted/40">
                  <Td mono>{q.quotationNumber}</Td>
                  <Td>{q.projectName ?? q.leadName ?? "—"}</Td>
                  <Td className="text-muted-foreground">{q.sourceType}</Td>
                  <Td numeric>{q._count.items}</Td>
                  <Td numeric className="font-medium">{formatPaise(q.totalAmount)}</Td>
                  <Td>
                    <Badge variant={STATUS_TONE[q.status] ?? "default"} size="sm">
                      {q.status.replace(/_/g, " ")}
                    </Badge>
                  </Td>
                </tr>
              ))
            )}
          </tbody>
        </DataTable>
      </section>
    </div>
  );
}

function ReviewPanel({ result, onConfirmed }: { result: BoqResponse; onConfirmed: () => void }) {
  const [confirmed, setConfirmed] = useState<Set<number>>(new Set());

  if (!result.quotation) {
    return (
      <Card className="p-6">
        <p className="text-sm text-muted-foreground">
          {result.message ?? "No material line items were found in that document."}
        </p>
      </Card>
    );
  }

  // Exceptions first — the reviewer's job is to resolve what the matcher was
  // unsure about, not to re-read what it got right.
  const sorted = [...result.matches].sort(
    (a, b) => Number(b.needsReview) - Number(a.needsReview) || a.lineIndex - b.lineIndex,
  );

  return (
    <Card className="p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="flex items-center gap-2 font-display text-base font-semibold">
            <FileSpreadsheet className="size-4 text-accent" />
            {result.quotation.quotationNumber}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {result.extracted.documentType.toUpperCase()}
            {result.extracted.projectName && ` · ${result.extracted.projectName}`}
            {` · ${result.quotation.itemCount} lines`}
          </p>
        </div>
        <div className="text-right">
          <p className="font-sans text-lg font-semibold">{formatPaise(result.quotation.totalAmount)}</p>
          <p className="text-2xs text-muted-foreground">incl. GST</p>
        </div>
      </div>

      {result.needsReview > 0 && (
        <p className="mt-4 flex items-start gap-2 rounded-[--radius-sm] border border-[color-mix(in_oklch,var(--color-warning)_40%,transparent)] bg-[color-mix(in_oklch,var(--color-warning)_10%,transparent)] px-3 py-2 text-xs">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-[--color-warning]" aria-hidden />
          <span>
            <strong>{result.needsReview}</strong>{" "}
            {result.needsReview === 1 ? "line needs" : "lines need"} your confirmation before this
            quotation can be sent. Nothing is sent to the customer until you resolve them.
          </span>
        </p>
      )}

      {result.extracted.notes && (
        <p className="mt-3 text-xs italic text-muted-foreground">
          Extractor note: {result.extracted.notes}
        </p>
      )}

      <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr>
              <Th>From document</Th>
              <Th numeric>Qty</Th>
              <Th>Matched SKU</Th>
              <Th numeric>Rate</Th>
              <Th>Confidence</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {sorted.map((m) => {
              const isConfirmed = confirmed.has(m.lineIndex);
              return (
                <tr
                  key={m.lineIndex}
                  className={m.needsReview && !isConfirmed ? "bg-[color-mix(in_oklch,var(--color-warning)_7%,transparent)]" : ""}
                >
                  <Td>
                    <span className="block max-w-xs truncate">{m.description}</span>
                    {m.specification && (
                      <span className="text-2xs text-muted-foreground">{m.specification}</span>
                    )}
                  </Td>
                  <Td numeric>
                    {m.quantity} <span className="text-2xs text-muted-foreground">{m.unit}</span>
                  </Td>
                  <Td>
                    {m.matchedName ? (
                      <>
                        <span className="block max-w-xs truncate">{m.matchedName}</span>
                        <span className="font-mono text-2xs text-muted-foreground">{m.sku}</span>
                      </>
                    ) : (
                      <span className="text-xs text-[--color-danger]">No match</span>
                    )}
                    <span className="mt-0.5 block text-2xs italic text-muted-foreground">{m.reason}</span>
                  </Td>
                  <Td numeric>{m.unitPrice !== null ? formatPaise(m.unitPrice) : "—"}</Td>
                  <Td>
                    <span className="flex items-center gap-2">
                      <span className="h-1.5 w-12 overflow-hidden rounded-full bg-muted">
                        <span
                          className="block h-full rounded-r-[4px]"
                          style={{
                            width: `${Math.max(m.confidence * 100, 3)}%`,
                            backgroundColor:
                              m.confidence >= 0.75
                                ? "var(--color-success)"
                                : m.confidence >= 0.4
                                  ? "var(--color-warning)"
                                  : "var(--color-danger)",
                          }}
                        />
                      </span>
                      <span className="text-2xs tabular-nums text-muted-foreground">
                        {Math.round(m.confidence * 100)}%
                      </span>
                    </span>
                  </Td>
                  <Td className="text-right">
                    {m.needsReview && !isConfirmed ? (
                      <ConfirmLineButton
                        quotationId={result.quotation!.id}
                        lineIndex={m.lineIndex}
                        variantId={m.variantId}
                        onDone={() => {
                          setConfirmed((s) => new Set(s).add(m.lineIndex));
                          onConfirmed();
                        }}
                      />
                    ) : (
                      <Check className="ml-auto size-4 text-[--color-success]" aria-label="Confirmed" />
                    )}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/**
 * Confirming a line resolves one exception. The API flips the quotation from
 * AI_REVIEW_PENDING to DRAFT once none remain.
 */
function ConfirmLineButton({
  quotationId,
  lineIndex,
  variantId,
  onDone,
}: {
  quotationId: string;
  lineIndex: number;
  variantId: string | null;
  onDone: () => void;
}) {
  const detail = useQuery({
    queryKey: ["quotation", quotationId],
    queryFn: () => api.get<{ items: Array<{ id: string; sortOrder: number }> }>(`/quotations/${quotationId}`),
  });

  const confirm = useMutation({
    mutationFn: (lineId: string) =>
      api.post(`/quotations/${quotationId}/lines/${lineId}/confirm`, { variantId }),
    onSuccess: onDone,
  });

  const lineId = detail.data?.items.find((i) => i.sortOrder === lineIndex)?.id;

  return (
    <Button
      size="sm"
      variant="outline"
      disabled={!lineId || confirm.isPending}
      onClick={() => lineId && confirm.mutate(lineId)}
    >
      {confirm.isPending && <Loader2 className="animate-spin" />}
      Confirm
    </Button>
  );
}
