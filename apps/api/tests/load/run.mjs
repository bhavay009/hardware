/**
 * Load smoke test.
 *
 * Deliberately modest: this answers "does the hot path fall over or leak
 * connections under sustained concurrency", not "what is our capacity". Real
 * capacity planning needs production-shaped data and a machine that is not also
 * running the database.
 *
 * Run the API first, then: npm run test:load
 */
import autocannon from "autocannon";

const BASE = process.env.LOAD_URL ?? "http://localhost:4000";
const TENANT = process.env.LOAD_TENANT_ID;

const scenarios = [
  { name: "health", path: "/health", needsTenant: false },
  { name: "catalogue list", path: "/api/v1/catalog/products?limit=24", needsTenant: true },
  { name: "categories", path: "/api/v1/catalog/categories", needsTenant: true },
];

// Thresholds are deliberately loose — this is a regression tripwire, not an SLA.
// A p99 above 1s or any non-2xx means something is structurally wrong.
const MAX_P99_MS = 1000;

async function run() {
  if (!TENANT) {
    console.error("LOAD_TENANT_ID is required so catalogue routes resolve a store.");
    process.exit(1);
  }

  let failed = false;

  for (const scenario of scenarios) {
    const result = await autocannon({
      url: `${BASE}${scenario.path}`,
      connections: 25,
      duration: 10,
      headers: scenario.needsTenant ? { "x-tenant-id": TENANT } : {},
    });

    const nonTwoXX = result.non2xx ?? 0;
    const p99 = result.latency.p99;

    // A wall of non-2xx here almost always means the rate limiter is doing its
    // job, not that the app is broken — 25 connections generate far more than
    // the 300/min budget. Say so, rather than leaving it as a mystery.
    if (nonTwoXX > 0) {
      console.error(
        `  ${scenario.name}: ${nonTwoXX} non-2xx responses. If these are 429s, ` +
          `restart the API with DISABLE_RATE_LIMIT=true so the run measures the ` +
          `application rather than the limiter.`,
      );
    }

    console.log(
      `${scenario.name.padEnd(18)} ` +
        `rps=${String(Math.round(result.requests.average)).padStart(6)} ` +
        `p50=${String(result.latency.p50).padStart(4)}ms ` +
        `p99=${String(p99).padStart(5)}ms ` +
        `errors=${nonTwoXX + result.errors}`,
    );

    if (nonTwoXX > 0 || result.errors > 0) {
      console.error(`  FAIL ${scenario.name}: ${nonTwoXX} non-2xx, ${result.errors} errors`);
      failed = true;
    }
    if (p99 > MAX_P99_MS) {
      console.error(`  FAIL ${scenario.name}: p99 ${p99}ms exceeds ${MAX_P99_MS}ms`);
      failed = true;
    }
  }

  process.exit(failed ? 1 : 0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
