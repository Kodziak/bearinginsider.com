import { chainConfig } from '@bearing/chains';
import { JSON_HEADERS } from '../http';
import {
  ATOMA_CHAIN_ID,
  ATOMA_USDC,
  ATOMA_VAULTS,
  ATOMA_VAULTS_SOURCE,
  atomaHealthUrl,
  atomaPerformanceUrl,
  atomaSnapshotSchema,
  atomaStatsUrl,
  parseAtomaIssuer,
  sharePriceApy,
  unitsToNumber,
  type AtomaSnapshot,
  type AtomaVault,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import {
  createPublicClient,
  fallback,
  http,
  parseAbi,
  type Address,
  type PublicClient,
} from 'viem';
import { arbitrum } from 'viem/chains';
import { Pipeline } from './base';

/**
 * Atoma vaults on Arbitrum, read on-chain at one block through multicall, plus the same views 7
 * and 30 days back on an archive endpoint for the share-price APY. Hourly. Atoma's own API
 * (stats, health) is a best-effort cross-check: a failure there leaves the issuer block null, a
 * failure on-chain throws.
 *
 * About 6 RPC requests (3 multicalls, block lookups) and 6 HTTP requests per run (stats, health and the daily performance series per vault).
 */
const HOUR = 3_600_000;
const DAY_S = 86_400;
const SHARE_DECIMALS = 12;
const USDC_DECIMALS = 6;
/** 1e6 shares: convertToAssets of this many share units, / 1e12, is USDC per share at full precision. */
const PRICE_PROBE = 10n ** 18n;

const vaultAbi = parseAbi([
  'function totalAssets() view returns (uint256)',
  'function totalSupply() view returns (uint256)',
  'function convertToAssets(uint256) view returns (uint256)',
  'function highWaterMark() view returns (uint256)',
  'function maxTotalAssets() view returns (uint256)',
  'function paused() view returns (bool)',
  'function getCurrentEpoch() view returns (uint256)',
  'function epochDuration() view returns (uint64)',
  'function lastUpdateAt() view returns (uint64)',
  'function PERFORMANCE_FEE_BPS() view returns (uint256)',
  'function WITHDRAWAL_FEE_BPS() view returns (uint256)',
]);

export interface Counter {
  rpc: number;
  http: number;
}

/** Hourly snapshot (source 'atoma:vaults'). */
export class AtomaVaultsPipeline extends Pipeline {
  readonly name = 'atoma-vaults';
  readonly intervalMs = 5 * 60_000;

  async poll(): Promise<void> {
    if ((await this.snapshotAgeMs(ATOMA_VAULTS_SOURCE)) < HOUR - 5 * 60_000) return;
    const counter: Counter = { rpc: 0, http: 0 };
    const snapshot = await collectAtomaSnapshot(counter, (msg) =>
      this.logger.warn({ pipeline: this.name }, msg),
    );
    await this.db
      .insert(apiSnapshots)
      .values({ source: ATOMA_VAULTS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      {
        pipeline: this.name,
        vaults: snapshot.vaults.length,
        block: snapshot.blockNumber,
        rpcRequests: counter.rpc,
        httpRequests: counter.http,
      },
      'snapshot stored',
    );
  }
}

/** Archive endpoints first: the 7d and 30d reads need old state. */
function arbitrumClient(counter: Counter): PublicClient {
  const rpc = chainConfig(ATOMA_CHAIN_ID).rpc.toSorted(
    (a, b) => Number(b.archive) - Number(a.archive),
  );
  return createPublicClient({
    chain: arbitrum,
    transport: fallback(
      rpc.map((e) =>
        http(e.url, {
          retryCount: 1,
          timeout: 20_000,
          onFetchRequest: () => {
            counter.rpc += 1;
          },
        }),
      ),
      { rank: false },
    ),
  }) as PublicClient;
}

/**
 * Block at or just before `target` (unix seconds): two secant steps from the head's average block
 * time. Exactness is not needed, the APY uses the timestamps of the blocks actually read.
 */
async function blockNear(
  client: PublicClient,
  head: { number: bigint; timestamp: bigint },
  target: bigint,
): Promise<{ number: bigint; timestamp: bigint }> {
  let lo = { number: head.number, timestamp: head.timestamp };
  // Arbitrum's nominal 0.25 s is a floor; real spacing varies, so start from it and correct.
  let guess = head.number - (head.timestamp - target) * 4n;
  for (let i = 0; i < 3; i++) {
    if (guess < 1n) guess = 1n;
    const b = await client.getBlock({ blockNumber: guess });
    const pt = { number: b.number, timestamp: b.timestamp };
    const diff = pt.timestamp - target;
    if (diff <= 0n && diff > -3_600n) return pt;
    // Secant through (lo, pt): blocks per second between the two points.
    const dt = lo.timestamp - pt.timestamp;
    const dn = lo.number - pt.number;
    if (dt === 0n || dn === 0n) return pt;
    guess = pt.number - (diff * dn) / dt - 1n;
    lo = pt;
  }
  const b = await client.getBlock({ blockNumber: guess < 1n ? 1n : guess });
  return { number: b.number, timestamp: b.timestamp };
}

async function getJson(url: string, counter: Counter): Promise<unknown> {
  counter.http += 1;
  const res = await fetch(url, {
    headers: JSON_HEADERS,
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.json();
}

const ratioOrNull = (bps: unknown) => (typeof bps === 'bigint' ? Number(bps) / 10_000 : null);

export async function collectAtomaSnapshot(
  counter: Counter,
  warn: (m: string) => void,
): Promise<AtomaSnapshot> {
  const client = arbitrumClient(counter);
  const head = await client.getBlock({ blockTag: 'latest' });
  const headPt = { number: head.number, timestamp: head.timestamp };
  const [old7, old30] = await Promise.all([
    blockNear(client, headPt, head.timestamp - BigInt(7 * DAY_S)),
    blockNear(client, headPt, head.timestamp - BigInt(30 * DAY_S)),
  ]);

  const fns = [
    'totalAssets',
    'totalSupply',
    'highWaterMark',
    'maxTotalAssets',
    'paused',
    'getCurrentEpoch',
    'epochDuration',
    'lastUpdateAt',
    'PERFORMANCE_FEE_BPS',
    'WITHDRAWAL_FEE_BPS',
  ] as const;
  const nowCalls = ATOMA_VAULTS.flatMap((v) => [
    {
      address: v.address as Address,
      abi: vaultAbi,
      functionName: 'convertToAssets',
      args: [PRICE_PROBE],
    },
    ...fns.map((fn) => ({ address: v.address as Address, abi: vaultAbi, functionName: fn })),
  ]);
  const priceCalls = ATOMA_VAULTS.map((v) => ({
    address: v.address as Address,
    abi: vaultAbi,
    functionName: 'convertToAssets',
    args: [PRICE_PROBE],
  }));
  type Results = { status: 'success' | 'failure'; result?: unknown }[];
  const read = (contracts: unknown[], blockNumber: bigint) =>
    client.multicall({ contracts: contracts as never, blockNumber }) as Promise<Results>;
  const [now, then7, then30] = await Promise.all([
    read(nowCalls, head.number),
    read(priceCalls, old7.number),
    read(priceCalls, old30.number),
  ]);

  const issuers = await Promise.all(
    ATOMA_VAULTS.map(async (v) => {
      try {
        const [stats, health, perf] = await Promise.all([
          getJson(atomaStatsUrl(v.apiId), counter),
          getJson(atomaHealthUrl(v.apiId), counter).catch(() => null),
          // One call per vault per run: the whole daily series since the first deposit.
          getJson(atomaPerformanceUrl(v.apiId), counter).catch((err) => {
            warn(
              `atoma: performance series failed for vault ${v.apiId}: ${String(err).slice(0, 120)}`,
            );
            return null;
          }),
        ]);
        const parsed = parseAtomaIssuer(
          v.apiId,
          stats,
          health,
          perf ?? undefined,
          perf ? new Date().toISOString() : undefined,
        );
        if (!parsed) warn(`atoma: stats for vault ${v.apiId} did not parse`);
        return parsed;
      } catch (err) {
        warn(`atoma: issuer API failed for vault ${v.apiId}: ${String(err).slice(0, 200)}`);
        return null;
      }
    }),
  );

  const per = fns.length + 1;
  const vaults: AtomaVault[] = ATOMA_VAULTS.map((v, i) => {
    const r = now.slice(i * per, (i + 1) * per);
    const ok = (k: number) => (r[k]?.status === 'success' ? r[k]!.result : undefined);
    const price = ok(0);
    const assets = ok(1);
    const supply = ok(2);
    if (typeof price !== 'bigint' || typeof assets !== 'bigint' || typeof supply !== 'bigint')
      throw new Error(`atoma: core views failed for ${v.address}`);
    const sharePrice = unitsToNumber(price, 12);
    const p7 =
      then7[i]?.status === 'success' ? unitsToNumber(then7[i]!.result as bigint, 12) : null;
    const p30 =
      then30[i]?.status === 'success' ? unitsToNumber(then30[i]!.result as bigint, 12) : null;
    const el7 = Number(head.timestamp - old7.timestamp);
    const el30 = Number(head.timestamp - old30.timestamp);
    const hwm = ok(3);
    const cap = ok(4);
    const epoch = ok(6);
    const epochDur = ok(7);
    const last = ok(8);
    if (p30 === null) warn(`atoma: no 30d-ago share price for ${v.slug} (not deployed yet?)`);
    return {
      slug: v.slug,
      apiId: v.apiId,
      name: v.name,
      symbol: v.symbol,
      address: v.address,
      chainId: ATOMA_CHAIN_ID,
      shareDecimals: SHARE_DECIMALS,
      asset: { address: ATOMA_USDC, symbol: 'USDC', decimals: USDC_DECIMALS },
      totalAssets: unitsToNumber(assets, USDC_DECIMALS),
      totalSupply: unitsToNumber(supply, SHARE_DECIMALS),
      sharePrice,
      sharePrice7dAgo: p7,
      sharePrice30dAgo: p30,
      window7dDays: p7 === null ? null : el7 / DAY_S,
      window30dDays: p30 === null ? null : el30 / DAY_S,
      apy7d: p7 === null ? null : sharePriceApy(sharePrice, p7, el7),
      apy30d: p30 === null ? null : sharePriceApy(sharePrice, p30, el30),
      apyDerivation:
        'convertToAssets(1e18 share units) now vs the block nearest 30 days earlier (and 7 days), compounded to a year from the blocks’ own timestamps',
      highWaterMark: typeof hwm === 'bigint' ? unitsToNumber(hwm, 12) : null,
      maxTotalAssets:
        typeof cap === 'bigint' && cap > 0n ? unitsToNumber(cap, USDC_DECIMALS) : null,
      paused: ok(5) === true,
      currentEpoch: typeof epoch === 'bigint' ? Number(epoch) : null,
      epochDurationSec: typeof epochDur === 'bigint' ? Number(epochDur) : null,
      lastNavUpdateAt: typeof last === 'bigint' ? Number(last) : null,
      performanceFee: ratioOrNull(ok(9)),
      withdrawalFee: ratioOrNull(ok(10)),
      issuer: issuers[i] ?? null,
    };
  });

  for (const v of vaults) {
    const api = v.issuer?.totalAssets;
    if (api && Math.abs(api - v.totalAssets) / v.totalAssets > 0.02)
      warn(
        `atoma: ${v.slug} API total assets ${api} differs from on-chain ${v.totalAssets} by >2%`,
      );
  }

  const snapshot: AtomaSnapshot = {
    fetchedAt: new Date().toISOString(),
    chainId: ATOMA_CHAIN_ID,
    blockNumber: Number(head.number),
    blockTimestamp: Number(head.timestamp),
    vaults,
  };
  const parsed = atomaSnapshotSchema.safeParse(snapshot);
  if (!parsed.success)
    throw new Error(
      `atoma: snapshot failed validation: ${JSON.stringify(parsed.error.issues.slice(0, 3))}`,
    );
  return parsed.data;
}

if (import.meta.main) {
  const counter: Counter = { rpc: 0, http: 0 };
  const snap = await collectAtomaSnapshot(counter, (m) => console.error('warn:', m));
  process.stdout.write(JSON.stringify(snap, null, 2) + '\n');
  console.error(`requests: rpc=${counter.rpc} http=${counter.http}`);
}
