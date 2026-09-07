import Redis from "ioredis";
import { env } from "@/config/env";
import { logger } from "@/lib/logger";

/**
 * Redis is optional. Configured, it backs distributed rate limiting and the
 * hot-catalogue cache; unconfigured, the API still runs with per-process
 * fallbacks — which is correct for local development and explicitly wrong for
 * a multi-instance deploy, so we warn.
 */
let client: Redis | null = null;

export function getRedis(): Redis | null {
  if (!env.REDIS_URL) return null;
  if (client) return client;

  client = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
    lazyConnect: false,
  });

  // A Redis outage must degrade the API, not crash it: rate limiting falls
  // back to memory and caches miss. An unhandled 'error' event would take the
  // process down.
  client.on("error", (err) => logger.error({ err }, "redis error"));
  client.on("connect", () => logger.info("redis connected"));

  return client;
}

export async function disconnectRedis(): Promise<void> {
  if (client) {
    await client.quit();
    client = null;
  }
}

export function assertRedisForProduction(): void {
  if (!env.REDIS_URL && env.NODE_ENV === "production") {
    logger.warn(
      "REDIS_URL is not set. Rate limits are per-process and will be N times looser behind a load balancer.",
    );
  }
}
