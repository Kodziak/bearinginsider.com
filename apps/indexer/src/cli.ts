import { chainConfig } from '@bearing/chains';
import { createDb, pipelineState, sources } from '@bearing/db';
import { registryContracts } from '@bearing/registry';
import { Command } from 'commander';
import { and, eq } from 'drizzle-orm';
import { logger } from './logger';
import { restoreMorphoBlock } from './morpho-http';
import { createPipelines } from './pipelines';
import { MorphoVaultsPipeline } from './pipelines/morpho-vaults';
import { resolveStartBlock, syncRegistry } from './registry-sync';
import { rpcPool } from './rpc/pool';
import { Scheduler } from './scheduler';

const MORPHO_BLOCK_KEY = 'morpho-http';

/** Restore a Morpho API block saved by an earlier process, and save new ones (see morpho-http). */
async function restoreMorphoBlockFrom(db: ReturnType<typeof createDb>): Promise<void> {
  const [row] = await db
    .select({ metadata: pipelineState.metadata })
    .from(pipelineState)
    .where(eq(pipelineState.name, MORPHO_BLOCK_KEY));
  const saved = (row?.metadata as { blocked?: { until: number; reason: string } } | null)?.blocked;
  if (saved && saved.until > Date.now())
    logger.warn({ until: new Date(saved.until).toISOString() }, 'morpho API block restored');
  restoreMorphoBlock(saved ?? null, (b) => {
    void db
      .insert(pipelineState)
      .values({ name: MORPHO_BLOCK_KEY, metadata: { blocked: b } })
      .onConflictDoUpdate({ target: pipelineState.name, set: { metadata: { blocked: b } } })
      .catch((err) => logger.error({ err: String(err) }, 'saving morpho block failed'));
  });
}

const program = new Command('bearing-indexer');

program
  .command('start')
  .description('sync the registry, then run every enabled pipeline on its timer')
  .option('--only <prefixes>', 'comma-separated pipeline name prefixes, e.g. logs-,accountable')
  .action(async (opts: { only?: string }) => {
    const db = createDb();
    await syncRegistry(db, logger);
    await restoreMorphoBlockFrom(db);
    const scheduler = new Scheduler(createPipelines({ db, logger }), logger);
    scheduler.start(opts.only?.split(','));
    const shutdown = async () => {
      scheduler.stop();
      await db.$close();
      process.exit(0);
    };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  });

program
  .command('run-once <name>')
  .description('run one pipeline cycle (exact name, e.g. accountable-api or logs-backfill:143)')
  .action(async (name: string) => {
    const db = createDb();
    await syncRegistry(db, logger);
    const pipeline = createPipelines({ db, logger }).find((p) => p.name === name);
    if (!pipeline) throw new Error(`unknown pipeline ${name}`);
    await pipeline.runOnce();
    await db.$close();
  });

program
  .command('morpho-vaults:dry <outPath>')
  .description('fetch the Morpho vaults snapshot and write it as JSON; touches no database')
  .action(async (outPath: string) => {
    const startedAt = performance.now();
    // collect() never reads the database, so the pipeline gets a stub.
    const pipeline = new MorphoVaultsPipeline({ db: undefined as never, logger });
    const snapshot = await pipeline.collect();
    await Bun.write(outPath, JSON.stringify(snapshot, null, 2));
    logger.info(
      {
        outPath,
        vaults: snapshot.vaults.length,
        skipped: snapshot.skipped,
        seconds: Math.round((performance.now() - startedAt) / 100) / 10,
      },
      'snapshot written',
    );
  });

program
  .command('status')
  .description('cursor, lag and backfill progress for every source')
  .action(async () => {
    const db = createDb();
    const rows = await db.select().from(sources).orderBy(sources.chainId, sources.productSlug);
    const heads = new Map<number, number>();
    for (const chainId of new Set(rows.map((r) => r.chainId))) {
      heads.set(chainId, await rpcPool(chainId, logger).finalizedBlock());
    }
    console.table(
      rows.map((r) => {
        const head = heads.get(r.chainId)!;
        const done = (r.syncedTo - r.startBlock + 1) / Math.max(1, head - r.startBlock + 1);
        return {
          chain: chainConfig(r.chainId).slug,
          product: r.productSlug,
          role: r.role,
          address: `${r.address.slice(0, 8)}…`,
          active: r.active === 1,
          syncedTo: r.syncedTo,
          lagBlocks: head - r.syncedTo,
          backfill: `${Math.min(100, done * 100).toFixed(1)}%`,
        };
      }),
    );
    await db.$close();
  });

program
  .command('backfill')
  .description('rewind one source cursor; the backfill lane re-walks it (idempotent)')
  .requiredOption('--chain <id>', 'chain id')
  .requiredOption('--address <address>', 'contract address')
  .option('--from-block <n>', 'block to restart from (default: start block)')
  .action(async (opts: { chain: string; address: string; fromBlock?: string }) => {
    const db = createDb();
    const where = and(
      eq(sources.chainId, Number(opts.chain)),
      eq(sources.address, opts.address.toLowerCase()),
    );
    const [row] = await db.select().from(sources).where(where);
    if (!row) throw new Error('source not found (is it in the registry?)');
    const from = opts.fromBlock ? Number(opts.fromBlock) : row.startBlock;
    await db
      .update(sources)
      .set({ syncedTo: from - 1 })
      .where(where);
    logger.info({ address: row.address, from }, 'cursor rewound');
    await db.$close();
  });

program
  .command('registry:resolve')
  .description('find deployment blocks for registry contracts that have no startBlock')
  .action(async () => {
    for (const c of registryContracts().filter((rc) => rc.startBlock === undefined)) {
      try {
        const block = await resolveStartBlock(c, logger);
        console.log(
          `${c.productSlug}\t${c.chainId}\t${c.role}\t${c.address}\tstartBlock: ${block}`,
        );
      } catch (err) {
        console.log(`${c.productSlug}\t${c.chainId}\t${c.address}\tFAILED ${String(err)}`);
      }
    }
  });

await program.parseAsync();
