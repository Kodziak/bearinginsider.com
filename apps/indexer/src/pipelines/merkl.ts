import {
  MERKL_REWARDS_SOURCE,
  MORPHO_VAULT_CHAINS,
  buildRewardsSnapshot,
  merklApiOpportunityListSchema,
  merklKey,
  merklRewardsSnapshotSchema,
  morphoVaultsSnapshotSchema,
  MORPHO_VAULTS_SOURCE,
  type MerklApiOpportunity,
  type MerklRewardsSnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { registryContracts } from '@bearing/registry';
import { desc, eq } from 'drizzle-orm';
import { Pipeline } from './base';

/**
 * Live reward campaigns from Merkl (https://api.merkl.xyz/v4) for the Morpho vaults in the latest
 * morpho:vaults snapshot and for Midas tokens / Accountable share tokens in the registry.
 * Mapping and units live in @bearing/core merkl.ts. Cost: one request per 50 live opportunities
 * per chain (about 9 per run for chains 1, 42161, 143), limit is 4200/min.
 */
const BASE = 'https://api.merkl.xyz/v4';
const PAGE = 50;
/** Hard stop per chain; chain 1 has about 210 live opportunities today. */
const MAX_PAGES = 40;
const MIN_GAP_MS = 250;
const FRESH_MS = 55 * 60_000;
const TRACKED_ROLES = new Set(['midas.token', 'accountable.shares']);

/** Hourly snapshot of Merkl rewards (source merkl:rewards). */
export class MerklPipeline extends Pipeline {
  readonly name = 'merkl';
  readonly intervalMs = 60 * 60_000;

  private lastRequestAt = 0;
  requests = 0;

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs(MERKL_REWARDS_SOURCE)) < FRESH_MS) return;

    const wanted = new Set(registryKeys());
    for (const k of await this.morphoVaultKeys()) wanted.add(k);
    const snapshot = await this.collect(wanted);
    await this.db
      .insert(apiSnapshots)
      .values({ source: MERKL_REWARDS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      {
        pipeline: this.name,
        requests: this.requests,
        items: snapshot.items.length,
        ...snapshot.coverage,
      },
      'snapshot stored',
    );
  }

  /** Fetch every live opportunity on the wanted chains and keep the matches. No database. */
  async collect(wanted: Set<string>): Promise<MerklRewardsSnapshot> {
    const chains = [...new Set([...wanted].map((k) => Number(k.split(':')[0])))].toSorted(
      (a, b) => a - b,
    );
    if (chains.length === 0) throw new Error('merkl: nothing to look up');
    this.requests = 0;
    const all: MerklApiOpportunity[] = [];
    for (const chainId of chains) all.push(...(await this.liveOpportunities(chainId)));
    const snapshot = buildRewardsSnapshot(all, wanted, chains, new Date().toISOString());
    return merklRewardsSnapshotSchema.parse(snapshot);
  }

  private async morphoVaultKeys(): Promise<string[]> {
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, MORPHO_VAULTS_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const parsed = morphoVaultsSnapshotSchema.safeParse(row?.payload);
    if (!parsed.success) {
      // A missing or drifted Morpho snapshot only narrows this run to the registry tokens.
      this.logger.warn({ pipeline: this.name }, 'no usable morpho:vaults snapshot');
      return [];
    }
    return parsed.data.vaults
      .filter((v) => (MORPHO_VAULT_CHAINS as readonly number[]).includes(v.chainId))
      .map((v) => merklKey(v.chainId, v.address));
  }

  private async liveOpportunities(chainId: number): Promise<MerklApiOpportunity[]> {
    const out: MerklApiOpportunity[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const rows = await this.get(
        `/opportunities?chainId=${chainId}&status=LIVE&items=${PAGE}&page=${page}`,
      );
      out.push(...rows);
      if (rows.length < PAGE) return out;
    }
    throw new Error(`merkl: chain ${chainId} has more than ${MAX_PAGES * PAGE} live opportunities`);
  }

  /** GET with three tries on 429, 5xx and network errors; schema drift throws, nothing is stored. */
  private async get(path: string): Promise<MerklApiOpportunity[]> {
    let lastError = '';
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt > 0) await Bun.sleep(2 ** attempt * 1_000);
      const wait = Math.max(0, this.lastRequestAt + MIN_GAP_MS - Date.now());
      if (wait > 0) await Bun.sleep(wait);
      this.lastRequestAt = Date.now();
      this.requests++;
      let res: Response;
      try {
        res = await fetch(`${BASE}${path}`, {
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(30_000),
        });
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        continue;
      }
      if (res.status === 429 || res.status >= 500) {
        lastError = String(res.status);
        const retryAfter = Number(res.headers.get('retry-after') ?? 0);
        if (res.status === 429 && retryAfter > 0) await Bun.sleep(Math.min(retryAfter, 60) * 1_000);
        continue;
      }
      const route = path.split('?')[0];
      if (!res.ok) throw new Error(`merkl ${route} ${res.status}`);
      const parsed = merklApiOpportunityListSchema.safeParse(await res.json());
      if (!parsed.success) {
        throw new Error(
          `merkl ${route} payload drifted: ${JSON.stringify(parsed.error.issues.slice(0, 3))}`,
        );
      }
      return parsed.data;
    }
    throw new Error(`merkl ${path.split('?')[0]} ${lastError}`);
  }
}

/** Midas tokens and Accountable share tokens from the registry. */
function registryKeys(): string[] {
  return registryContracts()
    .filter((c) => TRACKED_ROLES.has(c.role))
    .map((c) => merklKey(c.chainId, c.address));
}

/**
 * Dry run, touches no database: bun src/pipelines/merkl.ts [out.json] [morpho-vaults-snapshot.json]
 * The optional second file (a morpho:vaults snapshot, e.g. from morpho-vaults:dry) adds its vaults.
 */
if (import.meta.main) {
  const { logger } = await import('../logger');
  const [outPath, morphoPath] = process.argv.slice(2);
  const wanted = new Set(registryKeys());
  let morphoCount = 0;
  if (morphoPath) {
    const vaults = morphoVaultsSnapshotSchema.parse(await Bun.file(morphoPath).json()).vaults;
    for (const v of vaults) wanted.add(merklKey(v.chainId, v.address));
    morphoCount = vaults.length;
  }
  const pipeline = new MerklPipeline({ db: undefined as never, logger });
  const snap = await pipeline.collect(wanted);
  if (outPath) await Bun.write(outPath, JSON.stringify(snap, null, 2));
  const registry = new Set(registryKeys());
  const isMorpho = (i: { chainId: number; address: string }) =>
    !registry.has(merklKey(i.chainId, i.address));
  const morphoItems = snap.items.filter(isMorpho);
  console.error({
    requests: pipeline.requests,
    queried: snap.coverage.queried,
    morphoVaults: morphoCount,
    morphoMatched: new Set(morphoItems.map((i) => merklKey(i.chainId, i.address))).size,
    registryMatched: snap.items.length - morphoItems.length,
  });
  for (const i of snap.items.slice(0, 5)) {
    console.error(
      i.chainId,
      i.address,
      `${(i.aprTotal * 100).toFixed(2)}%`,
      i.byToken.map((t) => `${t.symbol} ${(t.apr * 100).toFixed(2)}%`).join(', '),
      i.endsAt ? new Date(i.endsAt).toISOString().slice(0, 10) : null,
      i.url,
    );
  }
}
