# Built from the repo root: docker build -f apps/indexer/Dockerfile .
FROM oven/bun:1.4.5-alpine AS deps
WORKDIR /app
COPY package.json bun.lock bunfig.toml ./
COPY apps/indexer/package.json apps/indexer/
COPY apps/web/package.json apps/web/
COPY packages/chains/package.json packages/chains/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
COPY packages/registry/package.json packages/registry/
RUN bun install --frozen-lockfile --production --ignore-scripts --filter @bearing/indexer --filter @bearing/db

FROM oven/bun:1.4.5-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/apps/indexer/node_modules ./apps/indexer/node_modules
COPY --from=deps /app/packages ./packages
COPY package.json tsconfig.base.json ./
COPY packages ./packages
COPY apps/indexer ./apps/indexer
USER bun
WORKDIR /app/apps/indexer
CMD ["bun", "src/cli.ts", "start"]
