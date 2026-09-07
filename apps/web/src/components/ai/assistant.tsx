"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle, Camera, Check, ImageIcon, Loader2, Mic, MicOff, Search, Sparkles, X,
} from "lucide-react";
import { Badge, Button, Card } from "@/components/ui";
import { api } from "@/lib/api-client";
import { userMessage } from "@/lib/api-error";
import { useAuthStore } from "@/stores/auth-store";

/**
 * The AI shopping assistant: natural-language search, voice ordering, and image
 * search in one surface.
 *
 * The governing rule, from the Phase 1 architecture: **AI proposes, a human
 * disposes.** Voice ordering renders a *draft* the customer edits and confirms;
 * nothing reaches the cart until they press the button. A misheard "fifteen"
 * instead of "fifty" is then a visible line to correct, not an order.
 */

type Mode = "text" | "voice" | "image";

interface AiSearchResponse {
  summary: string;
  clarification: string | null;
  degraded: boolean;
  results: Array<{
    variantId: string;
    sku: string;
    name: string;
    variantName: string;
    brand: string | null;
    unit: string;
    sellingPrice: number;
    available: string;
    relevance: number;
    reason: string;
  }>;
}

interface DraftLine {
  variantId: string;
  sku: string;
  productName: string;
  variantName: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  available: string;
  note?: string;
}

interface VoiceResponse {
  transcript: string;
  reply: string;
  lines: DraftLine[];
  unmatched: string[];
  subtotal: number;
  interactionId: string | null;
}

interface ImageResponse {
  attributes: {
    productType: string;
    category: string;
    material: string | null;
    brand: string | null;
    size: string | null;
    confidence: number;
  };
  results: AiSearchResponse["results"];
}

export function AiAssistant() {
  const [mode, setMode] = useState<Mode>("text");

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-5 flex justify-center gap-2" role="tablist" aria-label="Assistant mode">
        {(
          [
            { value: "text", label: "Ask", icon: Sparkles },
            { value: "voice", label: "Speak", icon: Mic },
            { value: "image", label: "Photo", icon: Camera },
          ] as const
        ).map((m) => (
          <button
            key={m.value}
            role="tab"
            aria-selected={mode === m.value}
            onClick={() => setMode(m.value)}
            className={
              mode === m.value
                ? "inline-flex items-center gap-2 rounded-full border border-accent bg-accent-subtle px-4 py-2 text-sm font-medium text-accent"
                : "inline-flex items-center gap-2 rounded-full border border-border px-4 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            }
          >
            <m.icon className="size-4" />
            {m.label}
          </button>
        ))}
      </div>

      {mode === "text" && <TextSearch />}
      {mode === "voice" && <VoiceOrder />}
      {mode === "image" && <ImageSearch />}
    </div>
  );
}

/* ── Natural-language search ────────────────────────────────────────────── */

function TextSearch() {
  const [query, setQuery] = useState("");
  const search = useMutation({
    mutationFn: (q: string) => api.post<AiSearchResponse>("/ai/search", { query: q }),
  });

  const examples = [
    "pipe for kitchen sink",
    "cement for slab, under 400 a bag",
    "12mm sariya",
    "what do I need to fit a bathroom tap",
  ];

  return (
    <div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (query.trim().length >= 2) search.mutate(query.trim());
        }}
      >
        <div className="relative">
          <Sparkles aria-hidden className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-accent" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Describe what you need, in your own words…"
            aria-label="Describe what you need"
            className="h-14 w-full rounded-full border border-border bg-surface pl-11 pr-28 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-[color-mix(in_oklch,var(--accent)_25%,transparent)]"
          />
          <Button type="submit" className="absolute right-2 top-2" disabled={search.isPending}>
            {search.isPending ? <Loader2 className="animate-spin" /> : <Search />}
            Ask
          </Button>
        </div>
      </form>

      {!search.data && !search.isPending && (
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {examples.map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => {
                setQuery(e);
                search.mutate(e);
              }}
              className="rounded-full border border-border px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-accent hover:text-accent"
            >
              {e}
            </button>
          ))}
        </div>
      )}

      <ErrorNote error={search.error} />

      {search.data && (
        <div className="mt-6">
          <p className="text-sm text-muted-foreground">{search.data.summary}</p>

          {/* Honest about capability: when embeddings are unavailable the results
              are keyword-based, and saying so beats quietly being worse. */}
          {search.data.degraded && search.data.results.length > 0 && (
            <p className="mt-2 flex items-center gap-1.5 text-2xs text-muted-foreground">
              <AlertTriangle className="size-3" aria-hidden />
              Showing keyword matches — semantic search is not enabled for this store.
            </p>
          )}

          {search.data.clarification && (
            <Card className="mt-4 border-accent/40 bg-accent-subtle p-4">
              <p className="text-sm">{search.data.clarification}</p>
            </Card>
          )}

          <ResultList results={search.data.results} />
        </div>
      )}
    </div>
  );
}

/* ── Voice ordering ─────────────────────────────────────────────────────── */

/**
 * Speech recognition runs **in the browser** via the Web Speech API — audio
 * never leaves the device, only the transcript is sent. That is both cheaper
 * and a materially smaller privacy surface than streaming microphone audio to a
 * server.
 */
function VoiceOrder() {
  const router = useRouter();
  const qc = useQueryClient();
  const isAuthed = useAuthStore((s) => s.accessToken !== null);
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [supported, setSupported] = useState(true);
  const [draft, setDraft] = useState<VoiceResponse | null>(null);
  const [edited, setEdited] = useState<Record<string, number>>({});
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const submit = useMutation({
    mutationFn: (t: string) => api.post<VoiceResponse>("/ai/voice-order", { transcript: t }),
    onSuccess: (data) => {
      setDraft(data);
      setEdited(Object.fromEntries(data.lines.map((l) => [l.variantId, l.quantity])));
    },
  });

  const accept = useMutation({
    mutationFn: (payload: { interactionId?: string; lines: Array<{ variantId: string; quantity: number }> }) =>
      api.post("/ai/accept-draft", payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["cart"] });
      router.push("/cart");
    },
  });

  useEffect(() => {
    const Ctor =
      (window as unknown as { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor })
        .SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: SpeechRecognitionCtor }).webkitSpeechRecognition;

    if (!Ctor) {
      setSupported(false);
      return;
    }

    const recognition = new Ctor();
    // en-IN so Indian English and Hinglish numerals ("das", "paanch") are
    // transcribed far more accurately than with en-US.
    recognition.lang = "en-IN";
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onresult = (event) => {
      let text = "";
      for (let i = 0; i < event.results.length; i++) {
        text += event.results[i]?.[0]?.transcript ?? "";
      }
      setTranscript(text);
    };
    recognition.onend = () => setListening(false);
    recognition.onerror = () => setListening(false);

    recognitionRef.current = recognition;
    return () => recognition.abort();
  }, []);

  const toggle = useCallback(() => {
    const r = recognitionRef.current;
    if (!r) return;
    if (listening) {
      r.stop();
      setListening(false);
    } else {
      setTranscript("");
      setDraft(null);
      r.start();
      setListening(true);
    }
  }, [listening]);

  if (!isAuthed) {
    return (
      <Card className="p-8 text-center">
        <Mic className="mx-auto size-6 text-muted-foreground" />
        <p className="mt-3 text-sm text-muted-foreground">
          Sign in to order by voice — the draft cart is tied to your account.
        </p>
        <Link href="/login?next=/assistant" className="mt-4 inline-block">
          <Button size="sm">Sign in</Button>
        </Link>
      </Card>
    );
  }

  return (
    <div>
      <Card className="p-8 text-center">
        {!supported ? (
          <>
            <MicOff className="mx-auto size-6 text-muted-foreground" />
            <p className="mt-3 text-sm text-muted-foreground">
              This browser does not support speech recognition. Type your order instead —
              it works exactly the same way.
            </p>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={toggle}
              aria-pressed={listening}
              aria-label={listening ? "Stop listening" : "Start listening"}
              className={
                listening
                  ? "relative mx-auto grid size-20 place-items-center rounded-full bg-accent text-accent-foreground"
                  : "relative mx-auto grid size-20 place-items-center rounded-full border border-border bg-surface transition-colors hover:border-accent"
              }
            >
              {listening && (
                <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-accent opacity-30" />
              )}
              <Mic className="relative size-7" />
            </button>
            <p className="mt-4 text-sm font-medium">
              {listening ? "Listening…" : "Tap and say your order"}
            </p>
            <p className="mt-1 text-2xs text-muted-foreground">
              e.g. “das bori cement aur paanch TMT bar 12mm”
            </p>
          </>
        )}

        <textarea
          value={transcript}
          onChange={(e) => setTranscript(e.target.value)}
          rows={2}
          placeholder="…or type the order here"
          aria-label="Order transcript"
          className="mt-5 w-full resize-none rounded-[--radius-sm] border border-border bg-surface-sunken px-4 py-3 text-center text-sm focus:border-accent focus:outline-none"
        />

        <Button
          className="mt-4"
          disabled={transcript.trim().length < 2 || submit.isPending}
          onClick={() => submit.mutate(transcript.trim())}
        >
          {submit.isPending && <Loader2 className="animate-spin" />}
          Build draft cart
        </Button>
      </Card>

      <ErrorNote error={submit.error} />
      <ErrorNote error={accept.error} />

      {draft && (
        <Card className="mt-5 p-5">
          <div className="flex items-start gap-2">
            <Sparkles className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
            <p className="text-sm">{draft.reply}</p>
          </div>

          {draft.lines.length > 0 && (
            <>
              <p className="mt-5 font-mono text-2xs uppercase tracking-wider text-muted-foreground">
                Draft — check every line before confirming
              </p>
              <ul className="mt-2 divide-y divide-border">
                {draft.lines.map((l) => (
                  <li key={l.variantId} className="flex flex-wrap items-center gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{l.productName}</p>
                      <p className="font-mono text-2xs text-muted-foreground">
                        {l.sku} · {l.variantName}
                      </p>
                      {l.note && (
                        <p className="mt-1 flex items-center gap-1 text-2xs text-[--color-warning]">
                          <AlertTriangle className="size-3" aria-hidden />
                          {l.note}
                        </p>
                      )}
                    </div>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={edited[l.variantId] ?? l.quantity}
                      onChange={(e) =>
                        setEdited((prev) => ({ ...prev, [l.variantId]: Number(e.target.value) }))
                      }
                      aria-label={`Quantity for ${l.productName}`}
                      className="h-9 w-20 rounded-[--radius-sm] border border-border bg-surface px-2 text-right text-sm tabular-nums"
                    />
                    <span className="w-12 text-2xs text-muted-foreground">
                      {l.unit.toLowerCase()}
                    </span>
                    <span className="w-24 text-right text-2xs text-muted-foreground">
                      rate on request
                    </span>
                  </li>
                ))}
              </ul>

              <div className="mt-4 border-t border-border pt-3">
                <span className="text-2xs text-muted-foreground">
                  Rates are quoted, not listed — send the list and we reply with prices.
                </span>
              </div>

              <Button
                size="lg"
                className="mt-4 w-full"
                disabled={accept.isPending}
                onClick={() =>
                  accept.mutate({
                    interactionId: draft.interactionId ?? undefined,
                    lines: draft.lines
                      .map((l) => ({ variantId: l.variantId, quantity: edited[l.variantId] ?? l.quantity }))
                      .filter((l) => l.quantity > 0),
                  })
                }
              >
                {accept.isPending ? <Loader2 className="animate-spin" /> : <Check />}
                Confirm and add to cart
              </Button>
            </>
          )}

          {draft.unmatched.length > 0 && (
            <div className="mt-4 rounded-[--radius-sm] border border-border bg-surface-sunken p-3">
              <p className="text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                Not stocked
              </p>
              <ul className="mt-1.5 space-y-0.5">
                {draft.unmatched.map((u) => (
                  <li key={u} className="text-xs text-muted-foreground">• {u}</li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

/* ── Image search ───────────────────────────────────────────────────────── */

function ImageSearch() {
  const [preview, setPreview] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const search = useMutation({
    mutationFn: (payload: { imageBase64: string; mediaType: string }) =>
      api.post<ImageResponse>("/ai/image-search", payload),
  });

  async function onFile(file: File) {
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) {
      window.alert("Upload a JPEG, PNG, WebP or GIF photo.");
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    setPreview(dataUrl);
    search.mutate({ imageBase64: dataUrl, mediaType: file.type });
  }

  return (
    <div>
      <Card className="p-6">
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          capture="environment"
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void onFile(file);
          }}
        />

        {preview ? (
          <div className="relative mx-auto max-w-xs">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview} alt="Uploaded item" className="w-full rounded-[--radius-md]" />
            <button
              type="button"
              onClick={() => {
                setPreview(null);
                search.reset();
                if (inputRef.current) inputRef.current.value = "";
              }}
              aria-label="Remove photo"
              className="absolute right-2 top-2 grid size-8 place-items-center rounded-full bg-surface/90 backdrop-blur"
            >
              <X className="size-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="grid w-full place-items-center rounded-[--radius-md] border border-dashed border-border py-14 transition-colors hover:border-accent"
          >
            <ImageIcon className="size-7 text-muted-foreground" aria-hidden />
            <span className="mt-3 text-sm font-medium">Photograph the item</span>
            <span className="mt-1 text-2xs text-muted-foreground">
              A fitting, a tool, a label — anything you can point a camera at
            </span>
          </button>
        )}

        {search.isPending && (
          <p className="mt-4 flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Identifying…
          </p>
        )}
      </Card>

      <ErrorNote error={search.error} />

      {search.data && (
        <div className="mt-5">
          <Card className="p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="accent" size="sm">{search.data.attributes.productType}</Badge>
              {search.data.attributes.brand && <Badge size="sm">{search.data.attributes.brand}</Badge>}
              {search.data.attributes.material && <Badge size="sm">{search.data.attributes.material}</Badge>}
              {search.data.attributes.size && <Badge size="sm">{search.data.attributes.size}</Badge>}
              {/* Confidence is shown, not hidden — a 40% identification should
                  look different to the user than a 95% one. */}
              <span className="ml-auto text-2xs text-muted-foreground tabular-nums">
                {Math.round(search.data.attributes.confidence * 100)}% confident
              </span>
            </div>
          </Card>
          <ResultList results={search.data.results} />
        </div>
      )}
    </div>
  );
}

/* ── Shared ─────────────────────────────────────────────────────────────── */

function ResultList({ results }: { results: AiSearchResponse["results"] }) {
  if (results.length === 0) {
    return (
      <p className="mt-6 rounded-[--radius-md] border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
        Nothing in this shop&apos;s catalogue matches that yet.
      </p>
    );
  }

  return (
    <ul className="mt-4 space-y-2">
      {results.map((r) => (
        <li key={r.variantId}>
          <Card interactive className="flex flex-wrap items-center gap-4 p-4">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{r.name}</p>
              <p className="font-mono text-2xs text-muted-foreground">
                {r.sku} · {r.variantName}
                {r.brand && ` · ${r.brand}`}
              </p>
              {r.reason && <p className="mt-1 text-xs text-muted-foreground">{r.reason}</p>}
            </div>
            <div className="text-right">
              <p className="text-sm font-semibold text-accent-text">Ask for rate</p>
              <p className="text-2xs text-muted-foreground">per {r.unit.toLowerCase()}</p>
            </div>
            <Badge variant={Number(r.available) > 0 ? "success" : "default"} size="sm">
              {Number(r.available) > 0 ? "In stock" : "Out of stock"}
            </Badge>
          </Card>
        </li>
      ))}
    </ul>
  );
}

function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="mt-4 rounded-[--radius-sm] border border-border px-3 py-2 text-xs text-[--color-danger]">
      {userMessage(error)}
    </p>
  );
}

/* ── Web Speech API types ───────────────────────────────────────────────────
   Not in TypeScript's DOM lib, and only the members actually used are declared. */

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;
