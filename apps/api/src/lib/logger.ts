import pino from "pino";
import { env, isProduction } from "@/config/env";

/**
 * Structured JSON logs in production (parseable by any log platform), pretty
 * output in development.
 *
 * The redact list is not optional: without it, a single `logger.info({ req })`
 * writes bearer tokens and passwords into permanent storage.
 */
export const logger = pino({
  level: env.LOG_LEVEL,
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "res.headers['set-cookie']",
      "*.password",
      "*.passwordHash",
      "*.token",
      "*.refreshToken",
      "*.tokenHash",
      "*.otp",
      "*.otpHash",
      "*.gatewaySignature",
      "*.secret_value",
    ],
    censor: "[redacted]",
  },
  ...(isProduction
    ? {}
    : { transport: { target: "pino-pretty", options: { colorize: true, translateTime: "HH:MM:ss" } } }),
});
