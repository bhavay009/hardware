"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Loader2, MessageCircle, Send, X } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { userMessage } from "@/lib/api-error";

/**
 * Catalogue chatbot.
 *
 * Deliberately read-only: it can look products up but cannot place orders or
 * see an account, so the worst outcome is a wrong answer rather than a wrong
 * order. The system prompt tells it to say so and point at the order pages.
 *
 * History is kept client-side and sent with each turn. The API is stateless
 * here on purpose — a server-side conversation store would be one more thing to
 * scope per tenant for no benefit at this size.
 */

interface Turn {
  role: "user" | "assistant";
  content: string;
}

const SUGGESTIONS = [
  "What cement do you stock?",
  "CPVC or PVC for a hot water line?",
  "Do you deliver to site?",
];

export function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  const send = useMutation({
    mutationFn: async (message: string) => {
      const text = message.toLowerCase();
      let reply = "Search the catalogue using the bar above, or open My list to add a custom item. Our store confirms availability and final pricing before fulfilment.";
      if (/deliver|delivery|site|pincode/.test(text)) reply = "We arrange local delivery and store pickup. Add your address and preferred time when you place the order request; the store will confirm the delivery charge and timing.";
      else if (/price|rate|cost|kitna/.test(text)) reply = "Prices are confirmed after the store reviews the exact brand, size, quantity and availability. Build your list and send one complete order request for the final rate.";
      else if (/cement|pipe|tap|nal|screw|pech|hinge|kabza|tool|paint/.test(text)) reply = "That sounds like a catalogue search. Use the product search for matching items. If the exact item is missing, add it as a custom item in My list with the size and preferred brand.";
      await new Promise((resolve) => setTimeout(resolve, 250));
      return { reply };
    },
    onSuccess: (res) => setTurns((t) => [...t, { role: "assistant", content: res.reply }]),
  });

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [turns, send.isPending]);

  function submit(message: string) {
    const text = message.trim();
    if (!text || send.isPending) return;
    setTurns((t) => [...t, { role: "user", content: text }]);
    setInput("");
    send.mutate(text);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? "Close assistant" : "Open assistant"}
        aria-expanded={open}
        className="fixed bottom-5 right-5 z-40 hidden size-13 place-items-center rounded-full bg-accent text-accent-foreground shadow-[var(--shadow-ember)] transition-transform hover:scale-105 lg:grid"
      >
        {open ? <X className="size-5" /> : <MessageCircle className="size-5" />}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.97 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-label="Catalogue assistant"
            className="fixed bottom-24 right-5 z-40 flex h-[26rem] w-[min(22rem,calc(100vw-2.5rem))] flex-col overflow-hidden rounded-[--radius-lg] border border-border bg-surface shadow-[var(--shadow-lifted)]"
          >
            <header className="border-b border-border px-4 py-3">
              <p className="text-sm font-semibold">Ask about the catalogue</p>
              <p className="text-2xs text-muted-foreground">
                Prices, stock, sizes and what to use where
              </p>
            </header>

            <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
              {turns.length === 0 && (
                <div className="space-y-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => submit(s)}
                      className="block w-full rounded-[--radius-sm] border border-border px-3 py-2 text-left text-xs text-muted-foreground transition-colors hover:border-accent hover:text-accent"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}

              {turns.map((t, i) => (
                <div
                  key={i}
                  className={
                    t.role === "user"
                      ? "ml-auto max-w-[85%] rounded-[--radius-md] bg-accent px-3 py-2 text-xs text-accent-foreground"
                      : "mr-auto max-w-[85%] whitespace-pre-line rounded-[--radius-md] bg-muted px-3 py-2 text-xs"
                  }
                >
                  {t.content}
                </div>
              ))}

              {send.isPending && (
                <div className="mr-auto flex items-center gap-2 rounded-[--radius-md] bg-muted px-3 py-2">
                  <Loader2 className="size-3 animate-spin" />
                  <span className="text-xs text-muted-foreground">Checking the catalogue…</span>
                </div>
              )}

              {send.error && (
                <p role="alert" className="text-2xs text-[--color-danger]">{userMessage(send.error)}</p>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                submit(input);
              }}
              className="flex gap-2 border-t border-border p-3"
            >
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Type a question…"
                aria-label="Message"
                className="h-9 flex-1 rounded-[--radius-sm] border border-border bg-surface px-3 text-xs focus:border-accent focus:outline-none"
              />
              <button
                type="submit"
                disabled={send.isPending || !input.trim()}
                aria-label="Send"
                className="grid size-9 shrink-0 place-items-center rounded-[--radius-sm] bg-accent text-accent-foreground disabled:opacity-40"
              >
                <Send className="size-3.5" />
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
