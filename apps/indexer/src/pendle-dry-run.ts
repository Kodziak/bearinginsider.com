/**
 * Dry run of the pendle-markets pipeline: reads the chain and writes the snapshot as JSON, writes no
 * database. `bun src/pendle-dry-run.ts <out.json> [previous.json]`. With a previous snapshot its
 * discovery cursor is reused (Monad's first scan spans several runs). With DATABASE_URL set, the
 * fallback USD prices are read (two SELECTs of the newest coingecko:pegs and chainlink rows);
 * without it (and without PRICES_JSON), every market's USD liquidity is null. CHAINS=1,42161 limits the run to those chains.
 */
import { CHAIN_IDS } from '@bearing/chains';
import { pendleSnapshotSchema, type FallbackPrice } from '@bearing/core';
import { createDb } from '@bearing/db';
import { logger } from './logger';
import { PendleMarketsPipeline } from './pipelines/pendle-markets';
import { loadFallbackPrices } from './pipelines/morpho-prices';
import { rpcPool } from './rpc/pool';

const [outPath, prevPath] = process.argv.slice(2);
if (!outPath) throw new Error('usage: bun src/pendle-dry-run.ts <out.json> [previous.json]');

const only = process.env.CHAINS?.split(',').map(Number);
const prev = prevPath ? pendleSnapshotSchema.parse(await Bun.file(prevPath).json()) : null;
// PRICES_JSON=<file> reads the prices from an earlier run's `<out>.prices.json` instead of the database.
const pricesFile = process.env.PRICES_JSON;
const db = !pricesFile && process.env.DATABASE_URL ? createDb(process.env.DATABASE_URL, 1) : null;
const prices: Map<string, FallbackPrice> = pricesFile
  ? new Map(Object.entries(await Bun.file(pricesFile).json()))
  : db
    ? await loadFallbackPrices(db)
    : new Map();
await db?.$close();
if (db)
  await Bun.write(`${outPath}.prices.json`, JSON.stringify(Object.fromEntries(prices), null, 2));

const pipeline = new PendleMarketsPipeline(
  { db: undefined as never, logger },
  new Map(
    CHAIN_IDS.filter((id) => !only || only.includes(id)).map((id) => [id, rpcPool(id, logger)]),
  ),
);
const startedAt = performance.now();
const snapshot = await pipeline.collect(prev, prices);
await Bun.write(outPath, JSON.stringify(snapshot, null, 2));
logger.info(
  {
    outPath,
    markets: snapshot.markets.length,
    failed: snapshot.failed,
    seconds: Math.round((performance.now() - startedAt) / 1000),
  },
  'pendle snapshot written',
);
