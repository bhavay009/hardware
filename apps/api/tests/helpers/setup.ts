/**
 * Global test setup.
 *
 * Environment must be populated before any `src/` module is imported: config/env
 * validates at module load and calls process.exit(1) on failure, which inside a
 * test run looks like a silent crash rather than a readable error.
 */
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET ??= "test-secret-that-is-long-enough-for-validation-1234";
process.env.DATABASE_URL ??=
  "postgresql://bhavaygoyal@localhost:5432/hardware_erp_test";
process.env.LOG_LEVEL ??= "silent";
process.env.CORS_ORIGINS ??= "http://localhost:3000";
