import { CHAIN_IDS } from '@bearing/chains';
import { JSON_HEADERS } from '../http';
import {
  LAGOON_VAULTS_SOURCE,
  lagoonDetailSchema,
  lagoonListItemSchema,
  lagoonListSchema,
  lagoonListUrl,
  lagoonSnapshotSchema,
  lagoonVaultUrl,
  toLagoonVault,
  type LagoonDetail,
  type LagoonListItem,
  type LagoonSnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { Pipeline } from './base';

/**
 * Hourly snapshot of Lagoon vaults from its public app API (app.lagoon.finance/api). One list
 * request (pageSize 100, about 60 vaults today), then one detail request per vault on a chain we
 * index with TVL at or above the listing floor, one at a time. Vaults under the floor keep their
 * list fields only (TVL, curator), so totals count them without extra requests.
 *
 * Lagoon publishes no rate limit. The list answers with cache-control max-age=30 from Vercel, so
 * requests are spaced 1.5 s apart (about 45 per run, once an hour), a 429 or 5xx waits for
 * Retry-After (or 10 s, doubling) up to three tries, and a vault whose detail still fails keeps its
 * list fields with no APY rather than failing the run. Only a failed list throws.
 */
const HOUR = 3_600_000;
const GAP_MS = 1_500;
const FLOOR_USD = 100_000;
const SUPPORTED = new Set<number>(CHAIN_IDS);

export interface Counter {
  http: number;
}

export class LagoonVaultsPipeline extends Pipeline {
  readonly name = 'lagoon-vaults';
  readonly intervalMs = 5 * 60_000;

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs(LAGOON_VAULTS_SOURCE)) < HOUR - 5 * 60_000) return;
    const counter: Counter = { http: 0 };
    const snapshot = await collectLagoonSnapshot(counter, (msg) =>
      this.logger.warn({ pipeline: this.name }, msg),
    );
    await this.db
      .insert(apiSnapshots)
      .values({ source: LAGOON_VAULTS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      {
        pipeline: this.name,
        vaults: snapshot.vaults.length,
        detailFailed: snapshot.vaults.filter((v) => !v.detailOk).length,
        httpRequests: counter.http,
      },
      'snapshot stored',
    );
  }
}

let nextAt = 0;
async function paced(url: string, counter: Counter): Promise<unknown> {
  let backoff = 10_000;
  for (let attempt = 0; ; attempt++) {
    const wait = nextAt - Date.now();
    if (wait > 0) await Bun.sleep(wait);
    nextAt = Date.now() + GAP_MS;
    counter.http += 1;
    const res = await fetch(url, {
      headers: JSON_HEADERS,
      signal: AbortSignal.timeout(20_000),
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

export async function collectLagoonSnapshot(
  counter: Counter,
  warn: (m: string) => void,
): Promise<LagoonSnapshot> {
  const items: LagoonListItem[] = [];
  let listed = 0;
  for (let page = 0; page < 10; page++) {
    const parsed = lagoonListSchema.safeParse(await paced(lagoonListUrl(page), counter));
    if (!parsed.success) throw new Error('lagoon: vault list did not parse');
    listed = parsed.data.totalCount ?? listed;
    for (const raw of parsed.data.vaults) {
      const item = lagoonListItemSchema.safeParse(raw);
      if (item.success) items.push(item.data);
      else warn(`lagoon: list item skipped, schema drift: ${JSON.stringify(raw).slice(0, 120)}`);
    }
    if (!parsed.data.hasNextPage) break;
  }
  if (items.length === 0) throw new Error('lagoon: empty vault list');

  const other = new Map<number, { name: string; vaults: number; tvlUsd: number }>();
  const inScope: LagoonListItem[] = [];
  for (const i of items) {
    const chainId = Number(i.chain.id);
    const tvl = i.state?.totalAssetsUsd ?? 0;
    if (!SUPPORTED.has(chainId)) {
      const o = other.get(chainId) ?? { name: i.chain.name, vaults: 0, tvlUsd: 0 };
      o.vaults += 1;
      o.tvlUsd += tvl;
      other.set(chainId, o);
      continue;
    }
    if (i.isVisible === false) continue;
    inScope.push(i);
  }

  const vaults = [];
  for (const i of inScope) {
    // Under the floor: list fields only (TVL counts in totals, the vault is not listed), no request.
    if ((i.state?.totalAssetsUsd ?? 0) < FLOOR_USD) {
      vaults.push(toLagoonVault(i, null));
      continue;
    }
    let detail: LagoonDetail | null = null;
    try {
      const parsed = lagoonDetailSchema.safeParse(
        await paced(lagoonVaultUrl(Number(i.chain.id), i.address), counter),
      );
      if (parsed.success) detail = parsed.data;
      else warn(`lagoon: detail for ${i.address} did not parse`);
    } catch (err) {
      warn(`lagoon: detail for ${i.address} failed: ${String(err).slice(0, 200)}`);
    }
    vaults.push(toLagoonVault(i, detail));
  }

  const snapshot: LagoonSnapshot = {
    fetchedAt: new Date().toISOString(),
    listed: listed || items.length,
    floorUsd: FLOOR_USD,
    vaults,
    otherChains: [...other.entries()]
      .map(([chainId, o]) => ({ chainId, name: o.name, vaults: o.vaults, tvlUsd: o.tvlUsd }))
      .toSorted((a, b) => b.tvlUsd - a.tvlUsd),
  };
  const parsed = lagoonSnapshotSchema.safeParse(snapshot);
  if (!parsed.success)
    throw new Error(
      `lagoon: snapshot failed validation: ${JSON.stringify(parsed.error.issues.slice(0, 3))}`,
    );
  return parsed.data;
}

if (import.meta.main) {
  const counter: Counter = { http: 0 };
  const snap = await collectLagoonSnapshot(counter, (m) => console.error('warn:', m));
  process.stdout.write(JSON.stringify(snap, null, 2) + '\n');
  console.error(`requests: http=${counter.http}`);
}
