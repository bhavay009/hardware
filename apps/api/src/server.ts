import express, { type Express, type Request, type Response } from "express";
import compression from "compression";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import pinoHttp from "pino-http";
import { env, isProduction } from "@/config/env";
import { logger } from "@/lib/logger";
import { errorHandler, globalRateLimit, notFoundHandler, requestContext, asyncHandler } from "@/middleware";
import { ForbiddenError } from "@/lib/errors";
import { apiRouter } from "@/routes";
import { handleWebhook } from "@/modules/payment/payment.service";
import { checkDatabase } from "@/lib/prisma";

export function createServer(): Express {
  const app = express();

  // Behind Vercel/Railway/nginx. Without this, req.ip is the proxy's address and
  // every rate limit becomes global rather than per-client.
  app.set("trust proxy", 1);
  app.disable("x-powered-by");

  app.use(
    helmet({
      // The API serves JSON, never HTML, so a restrictive CSP costs nothing.
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      crossOriginResourcePolicy: { policy: "same-site" },
      hsts: isProduction ? { maxAge: 31536000, includeSubDomains: true, preload: true } : false,
    }),
  );

  app.use(
    cors({
      // Allowlist, never a reflected origin — reflecting `Origin` with
      // credentials:true is equivalent to no CORS policy at all.
      origin(origin, callback) {
        if (!origin) return callback(null, true); // server-to-server, curl, health checks
        if (env.CORS_ORIGINS.includes(origin)) return callback(null, true);
        // Dev convenience only: the local frontend dev server's port isn't
        // stable (auto-assigned when the default port is taken), so any
        // localhost origin is allowed outside production rather than hand-
        // editing CORS_ORIGINS on every restart. Production still enforces
        // the explicit allowlist above.
        if (!isProduction && /^https?:\/\/localhost:\d+$/.test(origin)) return callback(null, true);
        // Passing an Error here surfaces as an unhandled 500 with a useless
        // body. A typed error gives the caller a real 403 and keeps the error
        // log meaningful — a misconfigured CORS_ORIGINS is by far the most
        // common cause and should be obvious, not buried in a stack trace.
        return callback(
          new ForbiddenError("Origin not allowed by CORS policy", { origin }),
        );
      },
      credentials: true,
      maxAge: 86400,
    }),
  );

  app.use(compression());
  app.use(cookieParser());
  app.use(requestContext);

  app.use(
    pinoHttp({
      logger,
      genReqId: (_req, res) => String(res.getHeader("x-request-id") ?? ""),
      // Successful requests at debug keeps production logs about problems.
      customLogLevel: (_req, res, err) =>
        err || res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "debug",
      autoLogging: { ignore: (req) => req.url === "/health" },
    }),
  );

  /* ── Health ──────────────────────────────────────────────────────────────
     Before the rate limiter and before auth: an orchestrator's liveness probe
     must never be throttled or rejected. */
  // Liveness: "is this process alive". Must never touch a dependency — a
  // database blip would otherwise make the orchestrator kill healthy pods.
  app.get("/health", (_req: Request, res: Response) => {
    res.json({ status: "ok", uptime: process.uptime(), env: env.NODE_ENV });
  });

  // Readiness: "should this instance receive traffic". This one *does* check
  // the database, so an instance that cannot reach Postgres is pulled from the
  // load balancer instead of serving 500s during a rolling deploy.
  app.get(
    "/ready",
    asyncHandler(async (_req: Request, res: Response) => {
      try {
        await checkDatabase();
        res.json({ status: "ready" });
      } catch (err) {
        logger.warn({ err }, "readiness check failed");
        res.status(503).json({ status: "not-ready", reason: "database unreachable" });
      }
    }),
  );

  /* ── Razorpay webhook ────────────────────────────────────────────────────
     Mounted BEFORE express.json() and with a raw body parser, because HMAC
     verification needs the exact bytes Razorpay signed. Once JSON.parse and
     re-serialise have happened, key order and whitespace differ and the
     signature can never match. */
  app.post(
    "/api/v1/webhooks/razorpay",
    express.raw({ type: "application/json", limit: "1mb" }),
    asyncHandler(async (req: Request, res: Response) => {
      const signature = req.get("x-razorpay-signature") ?? "";
      await handleWebhook(req.body as Buffer, signature);
      // Acknowledge fast. Razorpay retries on non-2xx, and slow processing here
      // produces duplicate deliveries.
      res.status(200).json({ received: true });
    }),
  );

  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true, limit: "1mb" }));

  app.use("/api/v1", globalRateLimit, apiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
