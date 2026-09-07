import { installBigIntSerializer } from "@/lib/json";
import { createServer } from "@/server";
import { env } from "@/config/env";
import { logger } from "@/lib/logger";
import { connectDatabase, disconnectDatabase } from "@/lib/prisma";
import { assertRedisForProduction, disconnectRedis } from "@/lib/redis";
import { startScheduler, stopScheduler } from "@/jobs/scheduler";

/**
 * Process bootstrap and, just as importantly, graceful shutdown.
 *
 * On SIGTERM the platform gives us a few seconds before SIGKILL. Using them to
 * drain in-flight requests and close the pool is the difference between a
 * zero-downtime deploy and a burst of 502s plus half-written transactions.
 */
async function main(): Promise<void> {
  // Must run before any response is serialised.
  installBigIntSerializer();

  await connectDatabase();
  assertRedisForProduction();

  if (env.DISABLE_RATE_LIMIT) {
    logger.warn(
      "DISABLE_RATE_LIMIT is set — every rate limit is off. This is for load testing only.",
    );
  }

  // Periodic work: reservation expiry, token pruning, ledger reconciliation.
  // Guarded by Postgres advisory locks so running multiple instances is safe.
  if (env.ENABLE_SCHEDULER) startScheduler();

  const app = createServer();
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, "api listening");
  });

  // Node's default 5s keep-alive is shorter than most load balancers', which
  // causes intermittent 502s when the LB reuses a socket we just closed.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  let shuttingDown = false;

  async function shutdown(signal: string): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "shutting down");

    // Hard deadline: if draining stalls, exit anyway rather than being SIGKILLed
    // mid-transaction.
    const force = setTimeout(() => {
      logger.error("graceful shutdown timed out, forcing exit");
      process.exit(1);
    }, 15_000);
    force.unref();

    stopScheduler();

    server.close(async () => {
      try {
        await disconnectRedis();
        await disconnectDatabase();
        logger.info("shutdown complete");
        process.exit(0);
      } catch (err) {
        logger.error({ err }, "error during shutdown");
        process.exit(1);
      }
    });
  }

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  // An unhandled rejection leaves the process in an unknown state. Log it, then
  // shut down cleanly rather than limping on and corrupting data.
  process.on("unhandledRejection", (reason) => {
    logger.fatal({ reason }, "unhandled promise rejection");
    void shutdown("unhandledRejection");
  });

  process.on("uncaughtException", (err) => {
    logger.fatal({ err }, "uncaught exception");
    void shutdown("uncaughtException");
  });
}

main().catch((err) => {
  logger.fatal({ err }, "failed to start api");
  process.exit(1);
});
