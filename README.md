# Bearing

Institutional market intelligence for digital assets: a read-only due-diligence dashboard for on-chain institutional yield (Midas, Accountable). Design docs are in `docs/` (INDEXING.md, DESIGN.md).

## Layout

```
apps/web         Next.js 16 (cache components, standalone). Reads @bearing/db in server components.
apps/indexer     Bun service: registry sync, RPC pool, pipelines, CLI.
packages/chains  chain configs, public RPC pool endpoints, ABIs, contract roles
packages/registry  curated products and contracts with start blocks (reviewed in PRs)
packages/core    domain types, external API schemas (zod), unit helpers
packages/db      drizzle schema, migrations, client
docker/          compose.yml (local + base), compose.prod.yml (VPS)
```

## Run locally

```sh
bun install
cp .env.example .env          # set POSTGRES_PASSWORD and DATABASE_URL
bun run docker:up             # db → migrate → indexer + web (http://127.0.0.1:3300)
bun run --cwd apps/indexer cli status   # needs DATABASE_URL pointing at the compose db
```

Development without Docker for the apps: start only `db` (`docker compose --env-file .env -f docker/compose.yml up -d db`), then `bun run db:migrate`, `bun run dev:indexer`, `bun run dev:web`.

## Indexer CLI (`bun run --cwd apps/indexer cli <cmd>`)

- `start [--only logs-,accountable]`: sync the registry, then run pipelines on their timers
- `run-once <pipeline>`: one cycle, e.g. `accountable-api` or `logs-backfill:143`
- `status`: cursor, lag and backfill % per source
- `backfill --chain 1 --address 0x… [--from-block N]`: rewind one cursor (idempotent re-walk)
- `registry:resolve`: find deployment blocks for registry entries without `startBlock`

## Adding a vault

1. Add the product and its contracts to `packages/registry/src/*.ts` without `startBlock`.
2. Run `cli registry:resolve` and paste the printed blocks in.
3. Deploy. The indexer registers the new sources and the backfill lane walks them from deployment to head, then they join the forward lane.

## Checks

`bun run verify` runs prettier check, oxlint, `tsc` (TypeScript 7) in every workspace, and `bun test`.

Rule: always the latest package versions (`bun add <pkg>@latest`; bunfig pins exact versions, Renovate updates).

## Deploy

Every push to `main` deploys the web app to Cloudflare Workers (`.github/workflows/deploy.yml`): `verify`, `cf:build`, `cf:deploy`, then the site audit against production. Changes that only touch docs, Markdown, changesets, the SDK or the indexer skip it. Run `bun run --cwd apps/web audit:site` against the dev server before pushing. Roll back with `bunx wrangler rollback` in `apps/web`.
