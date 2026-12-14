import { CHAIN_IDS } from '@bearing/chains';
import {
  EULER_VAULTS_SOURCE,
  eulerBatchUrl,
  eulerChainsUrl,
  eulerDetailSchema,
  eulerEntitiesUrl,
  eulerEntitySchema,
  eulerIntrinsicRowSchema,
  eulerIntrinsicUrl,
  eulerLabelSchema,
  eulerLabelsUrl,
  eulerListing,
  eulerListItemSchema,
  eulerListUrl,
  eulerPageSchema,
  eulerRewardRowSchema,
  eulerRewardsUrl,
  eulerSnapshotSchema,
  isEulerLendingVault,
  toEulerVault,
  type EulerDetail,
  type EulerEntity,
  type EulerIntrinsicRow,
  type EulerLabel,
  type EulerListItem,
  type EulerRewardRow,
  type EulerSnapshot,
  type EulerVault,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { Pipeline } from './base';

/**
 * Hourly snapshot of Euler v2 lending vaults from Euler's public Data API V3 (v3.euler.finance/v3).
 *
 * Per run, about 20 requests: the chain list (1); per indexed chain where Euler is deployed, the
 * vault list (100 a page: 3 for Ethereum, 1 for Arbitrum, 2 for Monad), one batch detail POST for
 * the vaults at or above the floor (collaterals included) and one labels page for the same
 * addresses; then the entity list, reward campaigns and intrinsic APYs for all chains at once (1
 * each); and two lists filtered to $100K for hidden vaults and for chains we do not index.
 *
 * Euler publishes 1,000 requests a minute without a key. Requests still go one at a time, 300 ms
 * apart; a 429 or 5xx waits for Retry-After (or 5 s, doubling) up to three tries, and a long
 * Retry-After gives up the run. A chain whose list or batch fails is left out of the snapshot and
 * named in failedChains; labels, rewards or intrinsic APY failing leave those fields empty and set
 * a flag. The run throws only when every indexed chain failed.
 */
const HOUR = 3_600_000;
const GAP_MS = 300;
const FLOOR_USD = 100_000;
const INDEXED = new Set<number>(CHAIN_IDS);

const CHAIN_NAME: Record<string, string> = {
  base: 'Base',
  hyperevm: 'HyperEVM',
  bsc: 'BNB Chain',
  unichain: 'Unichain',
  plasma: 'Plasma',
  avalanche: 'Avalanche',
  linea: 'Linea',
  arc: 'Arc',
  sonic: 'Sonic',
  optimism: 'Optimism',
  swell: 'Swell',
  berachain: 'Berachain',
  bob: 'BOB',
  tac: 'TAC',
};
const chainName = (n: string) => CHAIN_NAME[n] ?? n.charAt(0).toUpperCase() + n.slice(1);

export interface Counter {
  http: number;
}

export class EulerVaultsPipeline extends Pipeline {
  readonly name = 'euler-vaults';
  readonly intervalMs = 5 * 60_000;

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs(EULER_VAULTS_SOURCE)) < HOUR - 5 * 60_000) return;
    const counter: Counter = { http: 0 };
    const snapshot = await collectEulerSnapshot(counter, (msg) =>
      this.logger.warn({ pipeline: this.name }, msg),
    );
    await this.db
      .insert(apiSnapshots)
      .values({ source: EULER_VAULTS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      {
        pipeline: this.name,
        vaults: snapshot.vaults.length,
        failedChains: snapshot.failedChains,
        httpRequests: counter.http,
      },
      'snapshot stored',
    );
  }
}

let nextAt = 0;
async function paced(url: string, counter: Counter, body?: unknown): Promise<unknown> {
  let backoff = 5_000;
  for (let attempt = 0; ; attempt++) {
    const wait = nextAt - Date.now();
    if (wait > 0) await Bun.sleep(wait);
    nextAt = Date.now() + GAP_MS;
    counter.http += 1;
    const res = await fetch(url, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    if (res.ok) return res.json();
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= 2) throw new Error(`${url} -> ${res.status}`);
    const retryAfter = Number(res.headers.get('retry-after') ?? 0) * 1_000;
    // A long Retry-After is a block, not a hiccup: give up this run instead of holding it.
    if (retryAfter > 120_000)
      throw new Error(`${url} -> ${res.status}, retry-after ${retryAfter}ms`);
    nextAt = Date.now() + Math.max(retryAfter, backoff);
    backoff *= 2;
  }
}

/** Every page of a paged GET (limit 100), parsed per row; drifted rows are skipped with a warning. */
/** A row schema: anything with zod's safeParse. The indexer does not depend on zod itself. */
interface RowParser<T> {
  safeParse(x: unknown): { success: boolean; data?: T };
}

async function allPages<T>(
  url: (offset: number) => string,
  row: RowParser<T>,
  counter: Counter,
  warn: (m: string) => void,
  maxPages = 10,
): Promise<{ rows: T[]; total: number }> {
  const rows: T[] = [];
  let total = 0;
  for (let page = 0; page < maxPages; page++) {
    const parsed = eulerPageSchema.safeParse(await paced(url(page * 100), counter));
    if (!parsed.success) throw new Error(`euler: page did not parse: ${url(page * 100)}`);
    total = parsed.data.meta?.total ?? parsed.data.data.length;
    for (const raw of parsed.data.data) {
      const r = row.safeParse(raw);
      if (r.success && r.data !== undefined) rows.push(r.data);
      else warn(`euler: row skipped, schema drift: ${JSON.stringify(raw).slice(0, 120)}`);
    }
    if ((page + 1) * 100 >= total || parsed.data.data.length === 0) break;
  }
  return { rows, total };
}

const tally = () => ({ vaults: 0, tvlUsd: 0 });
const addTo = (t: { vaults: number; tvlUsd: number }, tvl: number | null | undefined) => {
  t.vaults += 1;
  t.tvlUsd += tvl ?? 0;
};
const k = (chainId: number, address: string) => `${chainId}:${address.toLowerCase()}`;

export async function collectEulerSnapshot(
  counter: Counter,
  warn: (m: string) => void,
): Promise<EulerSnapshot> {
  const now = Date.now();
  const chainsRaw = eulerPageSchema.parse(await paced(eulerChainsUrl, counter)).data as {
    id?: number;
    name?: string;
    status?: string;
  }[];
  const served = chainsRaw
    .filter((c) => typeof c.id === 'number' && (c.status ?? 'active') === 'active')
    .map((c) => ({ id: c.id!, name: chainName(c.name ?? String(c.id)) }));
  const ours = served.filter((c) => INDEXED.has(c.id)).map((c) => c.id);
  const others = served.filter((c) => !INDEXED.has(c.id));

  const failedChains: number[] = [];
  const chains: EulerSnapshot['chains'] = [];
  const picked: { item: EulerListItem; detail: EulerDetail }[] = [];
  const labels = new Map<string, EulerLabel>();
  let labelsOk = true;

  for (const chainId of ours) {
    try {
      const { rows: items, total } = await allPages(
        (o) => eulerListUrl([chainId], o),
        eulerListItemSchema,
        counter,
        warn,
      );
      const row = {
        chainId,
        listed: total,
        included: tally(),
        deprecated: tally(),
        notLendable: tally(),
        collateralOnly: tally(),
        belowFloor: tally(),
        unpriced: 0,
      };
      const candidates: EulerListItem[] = [];
      for (const i of items) {
        const listing = eulerListing(i);
        const tvl = i.totalSupplyUsd;
        if (listing === 'deprecated') addTo(row.deprecated, tvl);
        else if (listing === 'not-lendable') addTo(row.notLendable, tvl);
        else if (tvl === null || tvl === undefined) row.unpriced += 1;
        else if (tvl < FLOOR_USD) addTo(row.belowFloor, tvl);
        else candidates.push(i);
      }
      const byAddr = new Map(candidates.map((i) => [i.address.toLowerCase(), i]));
      if (candidates.length > 0) {
        const batch = eulerPageSchema.parse(
          await paced(eulerBatchUrl, counter, {
            chainId,
            addresses: candidates.map((i) => i.address),
            include: ['collaterals'],
          }),
        );
        for (const raw of batch.data) {
          const d = eulerDetailSchema.safeParse(raw);
          if (!d.success) {
            warn(`euler: detail skipped, schema drift: ${JSON.stringify(raw).slice(0, 120)}`);
            continue;
          }
          const item = byAddr.get(d.data.address.toLowerCase());
          if (!item) continue;
          if (d.data.isEscrow || !isEulerLendingVault(d.data)) {
            addTo(row.collateralOnly, item.totalSupplyUsd);
            continue;
          }
          addTo(row.included, item.totalSupplyUsd);
          picked.push({ item, detail: d.data });
        }
        // Labels for the included vaults only (at most 100 addresses a request).
        const addrs = picked.filter((p) => p.item.chainId === chainId).map((p) => p.item.address);
        for (let i = 0; i < addrs.length; i += 100) {
          try {
            const page = eulerPageSchema.parse(
              await paced(eulerLabelsUrl(chainId, addrs.slice(i, i + 100)), counter),
            );
            for (const raw of page.data) {
              const l = eulerLabelSchema.safeParse(raw);
              if (l.success) labels.set(k(l.data.chainId, l.data.address), l.data);
            }
          } catch (err) {
            labelsOk = false;
            warn(`euler: labels for chain ${chainId} failed: ${String(err).slice(0, 200)}`);
          }
        }
        // The labels can mark a vault deprecated before the visibility verdict does: either drops it.
        for (let i = picked.length - 1; i >= 0; i--) {
          const p = picked[i]!;
          if (p.item.chainId !== chainId) continue;
          const l = labels.get(k(chainId, p.item.address));
          if (!l?.isDeprecated && !l?.resolved?.deprecated) continue;
          picked.splice(i, 1);
          row.included.vaults -= 1;
          row.included.tvlUsd -= p.item.totalSupplyUsd ?? 0;
          addTo(row.deprecated, p.item.totalSupplyUsd);
        }
      }
      chains.push(row);
    } catch (err) {
      failedChains.push(chainId);
      warn(`euler: chain ${chainId} failed: ${String(err).slice(0, 200)}`);
    }
  }
  if (chains.length === 0) throw new Error('euler: every indexed chain failed');

  // Only chains that answered are queried below, so a failed chain adds no further requests.
  const okChains = chains.map((c) => c.chainId);

  const entities = new Map<string, EulerEntity>();
  try {
    const { rows } = await allPages(
      (o) => `${eulerEntitiesUrl}&offset=${o}`,
      eulerEntitySchema,
      counter,
      warn,
      3,
    );
    for (const e of rows) entities.set(e.id, e);
  } catch (err) {
    labelsOk = false;
    warn(`euler: entities failed: ${String(err).slice(0, 200)}`);
  }

  const rewards = new Map<string, EulerRewardRow>();
  let rewardsOk = true;
  try {
    const page = eulerPageSchema.parse(await paced(eulerRewardsUrl(okChains), counter));
    for (const raw of page.data) {
      const r = eulerRewardRowSchema.safeParse(raw);
      if (r.success) rewards.set(k(r.data.chainId, r.data.vault), r.data);
    }
  } catch (err) {
    rewardsOk = false;
    warn(`euler: rewards failed: ${String(err).slice(0, 200)}`);
  }

  const intrinsic = new Map<string, EulerIntrinsicRow>();
  let intrinsicOk = true;
  try {
    const { rows } = await allPages(
      (o) => `${eulerIntrinsicUrl(okChains)}&offset=${o}`,
      eulerIntrinsicRowSchema,
      counter,
      warn,
      3,
    );
    for (const r of rows) intrinsic.set(k(r.chainId, r.address), r);
  } catch (err) {
    intrinsicOk = false;
    warn(`euler: intrinsic APYs failed: ${String(err).slice(0, 200)}`);
  }

  // Hidden vaults (Euler's checks failed) at or above the floor: counted, never listed.
  const hidden: EulerSnapshot['hidden'] = [];
  try {
    const { rows } = await allPages(
      (o) => eulerListUrl(okChains, o, `&visibility=hidden,pending_review&minTvl=${FLOOR_USD}`),
      eulerListItemSchema,
      counter,
      warn,
      2,
    );
    for (const chainId of okChains) {
      const on = rows.filter((r) => r.chainId === chainId);
      if (on.length)
        hidden.push({
          chainId,
          vaults: on.length,
          tvlUsd: on.reduce((a, r) => a + (r.totalSupplyUsd ?? 0), 0),
        });
    }
  } catch (err) {
    warn(`euler: hidden count failed: ${String(err).slice(0, 200)}`);
  }

  // Chains we do not index: vaults Euler lists for lending at or above the floor.
  const otherChains: EulerSnapshot['otherChains'] = [];
  if (others.length > 0) {
    try {
      const { rows } = await allPages(
        (o) => eulerListUrl(others.map((c) => c.id).slice(0, 20), o, `&minTvl=${FLOOR_USD}`),
        eulerListItemSchema,
        counter,
        warn,
        3,
      );
      for (const c of others) {
        const on = rows.filter((r) => r.chainId === c.id && eulerListing(r) === 'listed');
        if (on.length)
          otherChains.push({
            chainId: c.id,
            name: c.name,
            vaults: on.length,
            tvlUsd: on.reduce((a, r) => a + (r.totalSupplyUsd ?? 0), 0),
          });
      }
      otherChains.sort((a, b) => b.tvlUsd - a.tvlUsd);
    } catch (err) {
      warn(`euler: other chains failed: ${String(err).slice(0, 200)}`);
    }
  }

  const vaults: EulerVault[] = picked.map(({ item, detail }) => {
    const key = k(detail.chainId, detail.address);
    return toEulerVault(detail, {
      label: labels.get(key),
      entities,
      rewards: rewards.get(key),
      intrinsic: intrinsic.get(k(detail.chainId, detail.asset.address)),
      visibility: item.visibility,
      now,
    });
  });

  const snapshot: EulerSnapshot = {
    fetchedAt: new Date(now).toISOString(),
    floorUsd: FLOOR_USD,
    vaults,
    chains,
    hidden,
    otherChains,
    failedChains,
    labelsOk,
    rewardsOk,
    intrinsicOk,
  };
  const parsed = eulerSnapshotSchema.safeParse(snapshot);
  if (!parsed.success)
    throw new Error(
      `euler: snapshot failed validation: ${JSON.stringify(parsed.error.issues.slice(0, 3))}`,
    );
  return parsed.data;
}

if (import.meta.main) {
  const counter: Counter = { http: 0 };
  const snap = await collectEulerSnapshot(counter, (m) => console.error('warn:', m));
  process.stdout.write(JSON.stringify(snap, null, 2) + '\n');
  console.error(`requests: http=${counter.http}`);
}
