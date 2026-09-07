import { AiInteractionKind, Prisma } from "@prisma/client";
// The SDK's structured-output and tool helpers are typed against zod v4, which
// zod 3.25+ ships as a subpath. Importing plain "zod" here gives a v3 type that
// the helpers reject.
import * as z from "zod/v4";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { AI_MODEL, DOMAIN_PREAMBLE, anthropic, assertNotRefused, textOf } from "./client";
import { retrieveCandidates } from "./retrieval.service";
import { logInteraction } from "./search.service";

/**
 * The voice / conversational ordering agent.
 *
 * A shop customer says "das bori cement aur paanch TMT bar 12mm" and expects a
 * cart. The naive implementation asks a model to parse that into JSON and hopes
 * the SKUs it names exist. This one gives Claude **tools** instead:
 *
 *   search_catalogue(query)  → real rows from this tenant's catalogue
 *   propose_line(...)        → records a line against a real variantId
 *
 * Two consequences follow, and both are the point:
 *
 * 1. **A proposed line always references a SKU that exists**, because the only
 *    way the model learns a variantId is by receiving it from a search result.
 *
 * 2. **Nothing is written to the cart.** The agent produces a *draft* that the
 *    customer confirms in the UI. Per the architecture rule set in Phase 1, no
 *    AI feature mutates business state directly — it proposes, a human disposes.
 *    A misheard "fifteen" instead of "fifty" is then a visible line to correct,
 *    not an order.
 */

export interface ProposedLine {
  variantId: string;
  sku: string;
  productName: string;
  variantName: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  available: string;
  /** Set when the model could not find what was asked for. */
  note?: string;
}

export interface AgentResult {
  transcript: string;
  reply: string;
  lines: ProposedLine[];
  unmatched: string[];
  subtotal: number;
  interactionId: string | null;
}

const MAX_TURNS = 8;

/**
 * Run the agent over a transcript (voice) or typed message (chat ordering).
 *
 * Uses the SDK tool runner rather than a hand-rolled loop: it owns the
 * request → execute → feed-back cycle, and the per-turn iteration still lets us
 * inspect every message, which is where the proposals are collected.
 */
export async function runOrderingAgent(input: {
  tenantId: string;
  transcript: string;
  membershipId?: string;
  sessionId?: string;
  source: "voice" | "chat";
}): Promise<AgentResult> {
  const startedAt = Date.now();

  // Accumulated by the tools as the model calls them. Closing over request-local
  // state keeps the tools pure from the model's perspective while giving us a
  // complete, ordered record of what it proposed.
  const proposals: ProposedLine[] = [];
  const unmatched: string[] = [];
  const toolCalls: Array<{ tool: string; input: unknown }> = [];

  const searchCatalogue = betaZodTool({
    name: "search_catalogue",
    description:
      "Search this shop's catalogue. Returns real products with their variantId, price, unit and available quantity. " +
      "Call once per distinct item the customer mentioned. Use trade English terms.",
    inputSchema: z.object({
      query: z.string().describe("Product terms, e.g. 'PPC cement 50kg bag' or 'TMT bar 12mm'"),
    }),
    run: async ({ query }) => {
      toolCalls.push({ tool: "search_catalogue", input: { query } });
      const results = await retrieveCandidates(input.tenantId, query, { limit: 6 });

      if (results.length === 0) {
        return `No catalogue matches for "${query}". Tell the customer this item is not stocked rather than substituting something else.`;
      }

      return results
        .map(
          (r) =>
            `variantId=${r.variantId} | ${r.name} — ${r.variantName} | brand=${r.brand ?? "unbranded"} | ₹${(r.sellingPrice / 100).toFixed(2)} per ${r.unit.toLowerCase()} | available=${r.available} ${r.unit.toLowerCase()} | sku=${r.sku}`,
        )
        .join("\n");
    },
  });

  const proposeLine = betaZodTool({
    name: "propose_line",
    description:
      "Add one line to the draft cart. Only ever use a variantId returned by search_catalogue. " +
      "Call once per item the customer wants.",
    inputSchema: z.object({
      variantId: z.string().describe("Exactly as returned by search_catalogue"),
      quantity: z.number().positive().describe("Quantity in the product's own unit"),
    }),
    run: async ({ variantId, quantity }) => {
      toolCalls.push({ tool: "propose_line", input: { variantId, quantity } });

      // Re-read from the database rather than trusting the model's echo. This
      // is the check that makes a fabricated or stale variantId impossible to
      // turn into a cart line, and it re-prices at current values.
      const variant = await prisma.productVariant.findFirst({
        where: { id: variantId, tenantId: input.tenantId, deletedAt: null, isActive: true },
        select: {
          id: true, sku: true, name: true, unit: true, sellingPrice: true,
          minOrderQuantity: true, stepQuantity: true,
          product: { select: { name: true } },
          stockItems: { select: { quantity: true, reserved: true } },
        },
      });

      if (!variant) {
        return `variantId ${variantId} is not a real product in this catalogue. Search again and use an exact variantId from the results.`;
      }

      const available = variant.stockItems.reduce(
        (acc, s) => acc.plus(s.quantity.minus(s.reserved)),
        new Prisma.Decimal(0),
      );

      const line: ProposedLine = {
        variantId: variant.id,
        sku: variant.sku,
        productName: variant.product.name,
        variantName: variant.name,
        unit: variant.unit,
        quantity,
        unitPrice: variant.sellingPrice,
        lineTotal: Math.round(variant.sellingPrice * quantity),
        available: available.toString(),
      };

      if (available.lessThan(quantity)) {
        line.note = `Only ${available.toString()} available`;
      }

      // Replace rather than append when the model corrects itself mid-turn.
      const existing = proposals.findIndex((p) => p.variantId === variant.id);
      if (existing >= 0) proposals[existing] = line;
      else proposals.push(line);

      return `Added: ${quantity} ${variant.unit.toLowerCase()} of ${variant.product.name} at ₹${(variant.sellingPrice / 100).toFixed(2)} each${line.note ? ` (${line.note})` : ""}.`;
    },
  });

  const noteUnavailable = betaZodTool({
    name: "note_unavailable",
    description: "Record that something the customer asked for is not stocked.",
    inputSchema: z.object({
      item: z.string().describe("What the customer asked for, in their words"),
    }),
    run: async ({ item }) => {
      toolCalls.push({ tool: "note_unavailable", input: { item } });
      unmatched.push(item);
      return `Noted "${item}" as unavailable.`;
    },
  });

  const runner = anthropic().beta.messages.toolRunner({
    model: AI_MODEL,
    max_tokens: 4096,
    thinking: { type: "adaptive" },
    output_config: { effort: "medium" },
    max_iterations: MAX_TURNS,
    system: `${DOMAIN_PREAMBLE}

You are taking an order the way a counter salesman would.

Process:
1. Identify every distinct item and quantity the customer mentioned.
2. Call search_catalogue once per item.
3. Call propose_line for each item you found, using the exact variantId from the search results.
4. Call note_unavailable for anything the shop does not stock.
5. Finish with one or two short sentences confirming what you have put in the draft.

Hard rules:
- Never call propose_line with a variantId you did not receive from search_catalogue.
- Never substitute a different product without saying so explicitly.
- If a quantity is ambiguous ("a few bags"), pick the most likely reading and say what you assumed.
- Quantities are in the product's own unit. Cement is bags, TMT bars are pieces, wire is coils.`,
    messages: [{ role: "user", content: input.transcript }],
    tools: [searchCatalogue, proposeLine, noteUnavailable],
  });

  let reply = "";

  try {
    for await (const message of runner) {
      assertNotRefused(message, "orderingAgent");
      const text = textOf(message.content as Array<{ type: string; text?: string }>);
      if (text) reply = text;
    }
  } catch (err) {
    logger.error({ err, tenantId: input.tenantId }, "ordering agent failed");
    await logInteraction({
      tenantId: input.tenantId,
      membershipId: input.membershipId,
      sessionId: input.sessionId,
      kind: input.source === "voice" ? AiInteractionKind.VOICE_ORDER : AiInteractionKind.CHATBOT,
      audioTranscript: input.transcript,
      errorMessage: err instanceof Error ? err.message : String(err),
      latencyMs: Date.now() - startedAt,
    });
    throw err;
  }

  const subtotal = proposals.reduce((a, l) => a + l.lineTotal, 0);

  const interactionId = await logInteraction({
    tenantId: input.tenantId,
    membershipId: input.membershipId,
    sessionId: input.sessionId,
    kind: input.source === "voice" ? AiInteractionKind.VOICE_ORDER : AiInteractionKind.CHATBOT,
    audioTranscript: input.transcript,
    input: input.transcript,
    output: { reply, lineCount: proposals.length, subtotal, unmatched },
    // Persisted so an AI-built cart is fully explainable to the customer and to
    // support: every line traces back to the search that produced it.
    toolCalls,
    latencyMs: Date.now() - startedAt,
  });

  return {
    transcript: input.transcript,
    reply: reply || "Here is the draft cart.",
    lines: proposals,
    unmatched,
    subtotal,
    interactionId,
  };
}

/* ── Catalogue chatbot ──────────────────────────────────────────────────── */

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

/**
 * Question-answering over the tenant's own catalogue.
 *
 * Same shape as the ordering agent minus the write-ish tools: it can look
 * products up but cannot propose lines, so the worst outcome is a wrong answer
 * rather than a wrong cart.
 */
export async function runCatalogueChat(input: {
  tenantId: string;
  message: string;
  history?: ChatTurn[];
  membershipId?: string;
  sessionId?: string;
}): Promise<{ reply: string; interactionId: string | null }> {
  const startedAt = Date.now();
  const toolCalls: Array<{ tool: string; input: unknown }> = [];

  const searchCatalogue = betaZodTool({
    name: "search_catalogue",
    description:
      "Look up products in this shop's catalogue to answer a question about price, availability, sizes or alternatives.",
    inputSchema: z.object({ query: z.string() }),
    run: async ({ query }) => {
      toolCalls.push({ tool: "search_catalogue", input: { query } });
      const results = await retrieveCandidates(input.tenantId, query, { limit: 8 });
      if (results.length === 0) return `No catalogue matches for "${query}".`;
      return results
        .map(
          (r) =>
            `${r.name} — ${r.variantName} | brand=${r.brand ?? "unbranded"} | ₹${(r.sellingPrice / 100).toFixed(2)} per ${r.unit.toLowerCase()} | available=${r.available} | sku=${r.sku}`,
        )
        .join("\n");
    },
  });

  const runner = anthropic().beta.messages.toolRunner({
    model: AI_MODEL,
    max_tokens: 2048,
    thinking: { type: "adaptive" },
    output_config: { effort: "low" },
    max_iterations: 5,
    system: `${DOMAIN_PREAMBLE}

Answer questions about this shop's products: price, availability, sizes, what to use where,
and sensible alternatives. Search the catalogue before answering anything factual about a
product. Two or three sentences is usually the right length. If the shop does not stock
something, say so and suggest the closest thing it does stock, labelled as an alternative.

You cannot place orders, check an order's status, or see a customer's account. For those,
tell them to use the order pages or contact the shop.`,
    messages: [
      ...(input.history ?? []).slice(-8).map((t) => ({ role: t.role, content: t.content })),
      { role: "user" as const, content: input.message },
    ],
    tools: [searchCatalogue],
  });

  let reply = "";
  for await (const message of runner) {
    assertNotRefused(message, "catalogueChat");
    const text = textOf(message.content as Array<{ type: string; text?: string }>);
    if (text) reply = text;
  }

  const interactionId = await logInteraction({
    tenantId: input.tenantId,
    membershipId: input.membershipId,
    sessionId: input.sessionId,
    kind: AiInteractionKind.CHATBOT,
    input: input.message,
    output: { reply },
    toolCalls,
    latencyMs: Date.now() - startedAt,
  });

  return { reply, interactionId };
}
