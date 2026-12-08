FROM node:22-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS dependencies
COPY package*.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./
RUN npm ci

FROM dependencies AS builder
COPY . .
RUN npm run build

FROM dependencies AS worker
COPY src ./src
COPY tsconfig.json ./
COPY scripts/init-storage.ts scripts/configure-db.mjs ./scripts/
ENV NODE_ENV=production
USER node
CMD ["node", "--import", "tsx", "src/server/workers/index.ts"]

FROM dependencies AS verification
RUN npx playwright install --with-deps chromium
COPY . .
CMD ["npx", "playwright", "test", "--workers=1"]

FROM base AS runner
ENV NODE_ENV=production
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
USER node
EXPOSE 3000
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
CMD ["node", "server.js"]
