/**
 * Dry run of the jupiter-lend pipeline: reads the Solana chain and writes the snapshot as JSON; no
 * database. `bun src/jupiter-lend-dry-run.ts <out.json>`.
 */
import { logger } from './logger';
import { JupiterLendPipeline } from './pipelines/jupiter-lend';

const [outPath] = process.argv.slice(2);
if (!outPath) throw new Error('usage: bun src/jupiter-lend-dry-run.ts <out.json>');
const snapshot = await new JupiterLendPipeline({ db: undefined as never, logger }).collect();
await Bun.write(outPath, JSON.stringify(snapshot, null, 2));
logger.info(
  { outPath, pools: snapshot.pools.length, slot: snapshot.slot },
  'jupiter lend snapshot written',
);
