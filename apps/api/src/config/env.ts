import { z } from "zod";

/**
 * Environment is validated once, at boot, and the process refuses to start if
 * anything is missing or malformed.
 *
 * The alternative — reading `process.env.FOO!` at the call site — turns a
 * misconfigured deploy into a 500 at 3am on whichever endpoint happens to touch
 * that variable first. Failing at startup means the bad deploy never takes
 * traffic.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),

  DATABASE_URL: z.string().url(),

  // Secrets are length-checked, not just presence-checked. A 12-character JWT
  // secret is functionally the same as no secret.
  JWT_ACCESS_SECRET: z.string().min(32, "JWT_ACCESS_SECRET must be >= 32 chars"),
  JWT_ACCESS_TTL: z.string().default("15m"),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),

  CORS_ORIGINS: z
    .string()
    .default("http://localhost:3000")
    .transform((s) => s.split(",").map((o) => o.trim()).filter(Boolean)),

  COOKIE_DOMAIN: z.string().optional(),

  REDIS_URL: z.string().url().optional(),

  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),

  /**
   * In-process scheduler. On by default; turn it off for a short-lived process
   * (a migration container, a one-off script) that should not start doing
   * background work.
   */
  ENABLE_SCHEDULER: z
    .string()
    .default("true")
    .transform((v) => v !== "false"),

  /**
   * Load-testing escape hatch. Disables rate limiting entirely so a load run
   * measures the application rather than the limiter. Never set in production —
   * the app warns loudly at boot if it is.
   */
  DISABLE_RATE_LIMIT: z
    .string()
    .optional()
    .transform((v) => v === "true"),

  // "silent" is a real pino level and is what test runs want.
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues
    .map((i) => `  • ${i.path.join(".") || "(root)"}: ${i.message}`)
    .join("\n");
  // Deliberately console + exit rather than throw: this runs before the logger
  // exists, and a stack trace here is noise.
  console.error(`\nInvalid environment configuration:\n${issues}\n`);
  process.exit(1);
}

export const env = parsed.data;

export const isProduction = env.NODE_ENV === "production";
export const isTest = env.NODE_ENV === "test";

/** Razorpay is optional in dev; guard at the point of use rather than at boot. */
export const razorpayConfigured = Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
