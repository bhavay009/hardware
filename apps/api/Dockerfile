# ── Build stage ──────────────────────────────────────────────────────────────
# A multi-stage build so the runtime image carries no TypeScript, no dev
# dependencies and no source — roughly a third of the size and a much smaller
# attack surface than a single-stage build.
FROM node:22-slim AS builder

WORKDIR /app

RUN apt-get update -y && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*

# Copy manifests first so `npm ci` is cached whenever only source changes.
COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
COPY packages/db/package.json ./packages/db/

# --ignore-scripts: postinstall hooks in transitive deps are arbitrary code
# execution at build time. Prisma's client is generated explicitly below.
RUN npm ci --ignore-scripts

COPY packages/db ./packages/db
COPY apps/api ./apps/api

RUN npx prisma generate --schema packages/db/prisma/schema.prisma
RUN npm run build --workspace=@hardware-erp/api

# Drop dev dependencies before they are copied into the runtime image.
RUN npm prune --omit=dev --ignore-scripts

# ── Runtime stage ────────────────────────────────────────────────────────────
FROM node:22-slim AS runtime

WORKDIR /app

# openssl is required by Prisma's query engine at runtime.
# tini reaps zombies and forwards signals, which is what makes the graceful
# SIGTERM shutdown in index.ts actually fire under a container runtime.
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl tini \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=builder /app/apps/api/dist ./apps/api/dist
COPY --from=builder /app/apps/api/package.json ./apps/api/
COPY --from=builder /app/packages/db ./packages/db
COPY --from=builder /app/package.json ./

# Run unprivileged. The node image ships a `node` user for exactly this.
USER node

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "apps/api/dist/index.js"]
