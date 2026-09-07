import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { logger } from "@/lib/logger";
import { PaymentError } from "@/lib/errors";

/**
 * Claude client and shared conventions for every AI feature.
 *
 * One model, one place: `claude-opus-5`. Extraction from a messy BOQ, matching
 * "bathroom pipe" to a CPVC elbow, and building a cart from spoken Hinglish are
 * all low-volume, high-consequence calls where a wrong answer costs a real
 * order. This is not the place to trade correctness for token price.
 */

export const AI_MODEL = "claude-opus-5";

const envSchema = z.object({
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  /**
   * Embeddings come from a separate provider — Claude has no embeddings
   * endpoint. Unset, semantic search degrades gracefully to lexical + trigram +
   * synonyms rather than failing.
   */
  EMBEDDING_API_KEY: z.string().min(1).optional(),
  EMBEDDING_MODEL: z.string().default("text-embedding-3-small"),
  EMBEDDING_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
});

const aiEnv = envSchema.parse(process.env);

export const aiConfigured = Boolean(aiEnv.ANTHROPIC_API_KEY);
export const embeddingsConfigured = Boolean(aiEnv.EMBEDDING_API_KEY);
export const embeddingConfig = {
  model: aiEnv.EMBEDDING_MODEL,
  baseUrl: aiEnv.EMBEDDING_BASE_URL,
  apiKey: aiEnv.EMBEDDING_API_KEY,
};

let client: Anthropic | null = null;

export function anthropic(): Anthropic {
  if (!aiConfigured) {
    // A 402 rather than a 500: the feature is unavailable by configuration, not
    // broken, and the client should show "AI search is off for this store"
    // rather than a generic failure.
    throw new PaymentError("AI features are not configured for this environment", {
      missing: "ANTHROPIC_API_KEY",
    });
  }
  client ??= new Anthropic({
    apiKey: aiEnv.ANTHROPIC_API_KEY!,
    maxRetries: 2,
    timeout: 120_000,
  });
  return client;
}

/**
 * Every AI feature in this system is scoped to one tenant's catalogue and one
 * country's trade vocabulary. Sharing the preamble means the domain knowledge —
 * that "nal" is a tap and "sariya" is rebar — is stated once.
 *
 * It is also a **cache prefix**: identical bytes at the front of every request
 * mean prompt caching can hit. Nothing volatile (timestamps, ids) belongs here.
 */
export const DOMAIN_PREAMBLE = `You are the catalogue assistant for an Indian hardware and construction-material business.

Domain vocabulary you must understand, including Hindi/Hinglish as spoken at a shop counter:
- "nal", "tap", "bib cock", "faucet" are the same family
- "sariya", "saria", "TMT", "rebar" all mean reinforcement bar
- "bori"/"bora" = bag (cement is sold in 50 kg bags)
- "bijli ka saman" = electrical goods; "paani ka saman" = plumbing goods
- "pop"/"POP" = plaster of Paris; "putty" = wall putty
- CPVC is for hot water, PVC for cold water and drainage, UPVC for windows/doors
- Pipe sizes are quoted in inches ("half inch", "1 inch"); TMT in mm (8, 10, 12, 16, 20, 25)
- Cement grades: OPC 43, OPC 53, PPC. Steel grades: Fe500, Fe500D, Fe550

Rules:
- Only ever refer to products that appear in the catalogue results you are given. Never invent a SKU, price, or stock figure.
- Prices are in Indian rupees and are shown to the user excluding GST unless stated.
- If the catalogue does not contain something the user asked for, say so plainly. Do not substitute silently.
- Be brief and concrete. This is a working tool for busy people, not a chat companion.`;

/**
 * Guard every response before reading `content`.
 *
 * Claude Opus 5 runs safety classifiers that can decline a request with a
 * successful HTTP 200 and `stop_reason: "refusal"` — in which case `content` is
 * empty or partial. Code that indexes `content[0]` unconditionally breaks.
 *
 * A hardware catalogue is not a domain that should trip these, but "should not"
 * is not an availability guarantee, and the failure is silent without this check.
 */
export function assertNotRefused(
  message: { stop_reason?: string | null; stop_details?: unknown },
  context: string,
): void {
  if (message.stop_reason === "refusal") {
    logger.warn({ context, stopDetails: message.stop_details }, "claude declined the request");
    throw new PaymentError(
      "The assistant could not process this request. Please rephrase or contact the store.",
      { reason: "REFUSAL" },
    );
  }
}

/** Concatenate the text blocks of a response, ignoring thinking and tool blocks. */
export function textOf(content: Array<{ type: string; text?: string }>): string {
  return content
    .filter((b): b is { type: "text"; text: string } => b.type === "text" && typeof b.text === "string")
    .map((b) => b.text)
    .join("")
    .trim();
}
