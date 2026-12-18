import {
  BLOCKHOUSE_BEDROCK,
  BLOCKHOUSE_ROYCO,
  BLOCKHOUSE_USDC_FEED,
  BLOCKHOUSE_VAULTS_SOURCE,
  DAY_MS,
  blockAtOrBefore,
  blockhouseSlug,
  blockhouseSnapshotSchema,
  toParetoVault,
  toRoycoMarket,
  toRoycoTranche,
  toUnits,
  utcDayStart,
  type BlockhouseSnapshot,
  type RoycoClaims,
  type RoycoMarketReads,
  type RoycoTrancheReads,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { chainConfig } from '@bearing/chains';
import { desc, eq } from 'drizzle-orm';
import { parseAbi } from 'viem';
import { logger } from '../logger';
import { rpcPool, type RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';
import { multicallAt } from './onchain-vaults';
import { headCalls, readsFrom } from './pareto-vaults';

/**
 * Blockhouse's credit vault on Ethereum, read from the chain only: no Blockhouse, Pareto or Royco
 * API. One snapshot an hour, every read at one pinned (finalized) block in one multicall: the
 * Bedrock vault with the Pareto reads (pareto-vaults.ts), the Royco market (kernel accounting
 * preview, oracle, collateral held, EntryPoint request settings), each tranche's totals and price
 * per share, and Chainlink USDC/USD.
 *
 * History: at the last block of each UTC day, the Bedrock vault's tranchePrice and value and each
 * tranche's NAV per share and NAV, kept in the snapshot (no table), 120 days. The vault was
 * deployed on 2026-08-20 and the market on 2026-08-28, so the window holds their whole life.
 * Backfill goes newest day first, 30 days a run (one multicall a day), and resumes from the
 * previous snapshot; a day before a contract existed is a gap and is not tried again.
 */
const HOUR = 3_600_000;
const MIN_AGE_MS = HOUR - 5 * 60_000;
export const HISTORY_DAYS = 120;
const KEEP_DAYS = 125;
const BACKFILL_DAYS_PER_RUN = 30;
const CHAIN_ID = BLOCKHOUSE_ROYCO.chainId;

const claims = '(uint256 collateralAssets, uint256 lptAssets, uint256 stShares, uint256 nav)';
const trancheAbi = parseAbi([
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function totalSupply() view returns (uint256)',
  `function totalAssets() view returns (${claims})`,
  `function convertToAssets(uint256) view returns (${claims})`,
  'function paused() view returns (bool)',
  'function maxDeposit(address) view returns (uint256)',
]);
const kernelAbi = parseAbi([
  'error STALE_SOURCE_PRICE()',
  'function paused() view returns (bool)',
  'function queryCollateralAssetOracle() view returns (uint256)',
  `function previewSyncTrancheAccountingFor(uint8) view returns ((uint8 marketState, uint256 collateralNAV, uint256 lptRawNAV, uint256 stEffectiveNAV, uint256 jtEffectiveNAV, uint256 jtImpermanentLoss, uint256 lptLiquidityPremium, uint256 stProtocolFee, uint256 jtProtocolFee, uint256 lptProtocolFee, uint256 coverageUtilizationWAD, uint256 liquidityUtilizationWAD, uint32 fixedTermEndTimestamp, uint256 minCoverageWAD, uint256 coverageLiquidationUtilizationWAD, uint256 minLiquidityWAD), ${claims}, uint256)`,
]);
const entryAbi = parseAbi([
  'function paused() view returns (bool)',
  'function getTrancheConfig(address) view returns ((uint8 trancheType, address kernel, address asset, (bool enabled, uint24 depositDelaySeconds, uint32 depositExpirySeconds, uint24 redemptionDelaySeconds, uint32 redemptionExpirySeconds, bool gateByOracleUpdate) baseConfig))',
]);
const oracleAbi = parseAbi([
  'function SOURCE_PRICE_STALENESS_THRESHOLD_SECONDS() view returns (uint256)',
  'error STALE_SOURCE_PRICE()',
]);
const erc20Abi = parseAbi(['function balanceOf(address) view returns (uint256)']);
const vaultAbi = parseAbi([
  'function getContractValue() view returns (uint256)',
  'function tranchePrice(address) view returns (uint256)',
]);
const feedAbi = parseAbi([
  'function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
  'function decimals() view returns (uint8)',
]);

type Hex = `0x${string}`;
type Call = {
  address: Hex;
  abi: readonly unknown[];
  functionName: string;
  args?: readonly unknown[];
};
type Res = { status: 'success'; result: unknown } | { status: 'failure'; error: unknown };

const ONE = 10n ** 18n;
/** maxDeposit takes a receiver; an address on no list stands for any depositor. */
const ANY = '0x0000000000000000000000000000000000000001' as Hex;
const ok = (r: Res | undefined) => (r?.status === 'success' ? r.result : undefined);

function trancheCalls(address: Hex): Record<string, Call> {
  const t = (functionName: string, args?: readonly unknown[]): Call => ({
    address,
    abi: trancheAbi,
    functionName,
    ...(args ? { args } : {}),
  });
  return {
    name: t('name'),
    symbol: t('symbol'),
    totalSupply: t('totalSupply'),
    totalAssets: t('totalAssets'),
    perShare: t('convertToAssets', [ONE]),
    paused: t('paused'),
    maxDeposit: t('maxDeposit', [ANY]),
    config: {
      address: BLOCKHOUSE_ROYCO.entryPoint,
      abi: entryAbi,
      functionName: 'getTrancheConfig',
      args: [address],
    },
  };
}

export function marketCalls(): Record<string, Call> {
  return {
    paused: { address: BLOCKHOUSE_ROYCO.kernel, abi: kernelAbi, functionName: 'paused' },
    entryPointPaused: {
      address: BLOCKHOUSE_ROYCO.entryPoint,
      abi: entryAbi,
      functionName: 'paused',
    },
    preview: {
      address: BLOCKHOUSE_ROYCO.kernel,
      abi: kernelAbi,
      functionName: 'previewSyncTrancheAccountingFor',
      args: [0],
    },
    oracle: {
      address: BLOCKHOUSE_ROYCO.kernel,
      abi: kernelAbi,
      functionName: 'queryCollateralAssetOracle',
    },
    oracleMaxAge: {
      address: BLOCKHOUSE_ROYCO.oracle,
      abi: oracleAbi,
      functionName: 'SOURCE_PRICE_STALENESS_THRESHOLD_SECONDS',
    },
    collateralHeld: {
      address: BLOCKHOUSE_BEDROCK.aa,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [BLOCKHOUSE_ROYCO.kernel],
    },
  };
}

const feedCalls = (): Record<string, Call> => ({
  round: { address: BLOCKHOUSE_USDC_FEED.feed, abi: feedAbi, functionName: 'latestRoundData' },
  dec: { address: BLOCKHOUSE_USDC_FEED.feed, abi: feedAbi, functionName: 'decimals' },
});

function usdcPrice(row: Record<string, Res> | undefined): { price: number; at: number } | null {
  const round = ok(row?.round) as readonly [bigint, bigint, bigint, bigint, bigint] | undefined;
  const dec = ok(row?.dec) as number | undefined;
  return round && dec !== undefined && round[1] > 0n
    ? { price: toUnits(round[1], Number(dec)), at: Number(round[3]) * 1000 }
    : null;
}

const claimsOf = (v: unknown): RoycoClaims | null => {
  if (!v || typeof v !== 'object') return null;
  const c = v as Record<string, bigint>;
  return {
    collateralAssets: String(c.collateralAssets),
    lptAssets: String(c.lptAssets),
    stShares: String(c.stShares),
    nav: String(c.nav),
  };
};
/** The oracle's revert when the Bedrock price is older than its limit (selector 0x71499229). */
const staleRevert = (err: unknown) =>
  /STALE_SOURCE_PRICE|0x71499229/.test(err instanceof Error ? err.message : String(err))
    ? true
    : null;
const str = (v: unknown) => (typeof v === 'bigint' ? v.toString() : null);

export function trancheReadsFrom(row: Record<string, Res> | undefined): RoycoTrancheReads {
  const cfg = ok(row?.config) as { baseConfig: Record<string, unknown> } | undefined;
  const b = cfg?.baseConfig;
  return {
    name: (ok(row?.name) as string | undefined) ?? null,
    symbol: (ok(row?.symbol) as string | undefined) ?? null,
    totalSupply: str(ok(row?.totalSupply)),
    totalAssets: claimsOf(ok(row?.totalAssets)),
    perShare: claimsOf(ok(row?.perShare)),
    paused: (ok(row?.paused) as boolean | undefined) ?? null,
    maxDeposit: str(ok(row?.maxDeposit)),
    config: b
      ? {
          enabled: Boolean(b.enabled),
          depositDelaySeconds: Number(b.depositDelaySeconds),
          depositExpirySeconds: Number(b.depositExpirySeconds),
          redemptionDelaySeconds: Number(b.redemptionDelaySeconds),
          redemptionExpirySeconds: Number(b.redemptionExpirySeconds),
          gateByOracleUpdate: Boolean(b.gateByOracleUpdate),
        }
      : null,
  };
}

export function marketReadsFrom(row: Record<string, Res> | undefined): RoycoMarketReads {
  const preview = ok(row?.preview) as readonly [Record<string, bigint | number>] | undefined;
  const p = preview?.[0];
  return {
    paused: (ok(row?.paused) as boolean | undefined) ?? null,
    entryPointPaused: (ok(row?.entryPointPaused) as boolean | undefined) ?? null,
    preview: p
      ? {
          marketState: Number(p.marketState),
          collateralNAV: String(p.collateralNAV),
          stEffectiveNAV: String(p.stEffectiveNAV),
          jtEffectiveNAV: String(p.jtEffectiveNAV),
          jtImpermanentLoss: String(p.jtImpermanentLoss),
          coverageUtilizationWAD: String(p.coverageUtilizationWAD),
          minCoverageWAD: String(p.minCoverageWAD),
          coverageLiquidationUtilizationWAD: String(p.coverageLiquidationUtilizationWAD),
        }
      : null,
    oracle: str(ok(row?.oracle)),
    oracleStale: row?.oracle?.status === 'failure' ? staleRevert(row.oracle.error) : null,
    oracleMaxAge: str(ok(row?.oracleMaxAge)),
    collateralHeld: str(ok(row?.collateralHeld)),
  };
}

/** What a day's history needs: the vault's value and price, each tranche's NAV and price. */
function historyCalls(): Map<string, Record<string, Call>> {
  return new Map<string, Record<string, Call>>([
    [
      'base',
      {
        value: {
          address: BLOCKHOUSE_BEDROCK.vault,
          abi: vaultAbi,
          functionName: 'getContractValue',
        },
        price: {
          address: BLOCKHOUSE_BEDROCK.vault,
          abi: vaultAbi,
          functionName: 'tranchePrice',
          args: [BLOCKHOUSE_BEDROCK.aa],
        },
      },
    ],
    ...BLOCKHOUSE_ROYCO.tranches.map(
      (t) =>
        [
          t.key,
          {
            total: { address: t.address, abi: trancheAbi, functionName: 'totalAssets' },
            perShare: {
              address: t.address,
              abi: trancheAbi,
              functionName: 'convertToAssets',
              args: [ONE],
            },
          },
        ] as const,
    ),
    ['__feed', feedCalls()],
  ]);
}

const dayOf = (t: number) => utcDayStart(t) + DAY_MS;
type Series = { history: [number, number][]; tvlHistory: [number, number][]; gaps: number[] };

export interface CollectOptions {
  pool: RpcPool;
  prev: BlockhouseSnapshot | null;
  log: (msg: string) => void;
  now?: number;
  backfillDaysPerRun?: number;
}

/** One run: the head read, then a paced slice of the daily backfill. Throws only when the head fails. */
export async function collectBlockhouseSnapshot(
  o: CollectOptions,
): Promise<{ snapshot: BlockhouseSnapshot; pendingDays: number }> {
  const now = o.now ?? Date.now();
  const errors: string[] = [];
  const { pool } = o;

  let pinned = await pool.call('any', (c) => c.getBlock({ blockTag: 'finalized' }));
  if (now - Number(pinned.timestamp) * 1000 > HOUR) {
    const latest = await pool.call('any', (c) => c.getBlockNumber());
    pinned = await pool.call('archive', (c) => c.getBlock({ blockNumber: latest - 64n }));
    errors.push('finalized block older than an hour; read 64 below the head');
  }
  const blockAt = new Date(Number(pinned.timestamp) * 1000).toISOString();
  const head = await multicallAt(
    pool,
    pinned.number,
    new Map<string, Record<string, Call>>([
      ['base', headCalls(BLOCKHOUSE_BEDROCK)],
      ['market', marketCalls()],
      ...BLOCKHOUSE_ROYCO.tranches.map((t) => [t.key, trancheCalls(t.address)] as const),
      ['__feed', feedCalls()],
    ]),
  );
  const feed = usdcPrice(head.get('__feed'));
  if (!feed) errors.push(`${BLOCKHOUSE_USDC_FEED.description}: feed not read`);
  const usd = feed
    ? {
        price: feed.price,
        at: new Date(feed.at).toISOString(),
        source: `Chainlink ${BLOCKHOUSE_USDC_FEED.description} on Ethereum`,
      }
    : null;

  // Daily history, newest missing day first. One series per product key.
  const keys = ['base', ...BLOCKHOUSE_ROYCO.tranches.map((t) => t.key)];
  const prevSeries = new Map<string, Series>();
  if (o.prev?.base)
    prevSeries.set('base', {
      history: o.prev.base.history,
      tvlHistory: o.prev.base.tvlHistory,
      gaps: o.prev.base.historyGaps ?? [],
    });
  for (const t of o.prev?.tranches ?? [])
    prevSeries.set(t.key, {
      history: t.history,
      tvlHistory: t.tvlHistory,
      gaps: t.historyGaps ?? [],
    });
  const window = Array.from({ length: HISTORY_DAYS + 1 }, (_, i) => utcDayStart(now) - i * DAY_MS);
  const todo = window.filter((d) =>
    keys.some((k) => {
      const s = prevSeries.get(k);
      const have = new Set((s?.history ?? []).map(([t]) => dayOf(t)));
      return !have.has(d) && !(s?.gaps ?? []).includes(d);
    }),
  );
  const perRun = o.backfillDaysPerRun ?? BACKFILL_DAYS_PER_RUN;
  let pendingDays = Math.max(0, todo.length - perRun);
  const add = new Map<string, Series>(
    keys.map((k) => [k, { history: [], tvlHistory: [], gaps: [] }]),
  );
  const blockTimeSec = chainConfig(CHAIN_ID).blockTimeSec;
  const stamps = new Map<number, number>();
  const ts = async (n: number) => {
    const hit = stamps.get(n);
    if (hit !== undefined) return hit;
    const t = Number(
      (await pool.call('archive', (c) => c.getBlock({ blockNumber: BigInt(n) }))).timestamp,
    );
    stamps.set(n, t);
    return t;
  };
  let hi = { number: Number(pinned.number), timestamp: Number(pinned.timestamp) };
  for (const day of todo.slice(0, perRun)) {
    const target = day / 1000;
    try {
      if (hi.timestamp <= target) continue; // that midnight is not finalized yet
      let back = Math.ceil(((hi.timestamp - target) / blockTimeSec) * 1.2) + 10;
      let lo = { number: Math.max(1, hi.number - back), timestamp: 0 };
      lo.timestamp = await ts(lo.number);
      while (lo.timestamp > target && lo.number > 1) {
        back *= 2;
        lo = { number: Math.max(1, hi.number - back), timestamp: 0 };
        lo.timestamp = await ts(lo.number);
      }
      const { block } = await blockAtOrBefore(target, { timestampOf: ts, lo, hi, blockTimeSec });
      const at = (await ts(block)) * 1000;
      const res = await multicallAt(pool, BigInt(block), historyCalls());
      const price = usdcPrice(res.get('__feed'))?.price;
      const base = res.get('base');
      const p = ok(base?.price) as bigint | undefined;
      const v = ok(base?.value) as bigint | undefined;
      const s = add.get('base')!;
      if (p === undefined || v === undefined || p === 0n) s.gaps.push(day);
      else {
        const d = BLOCKHOUSE_BEDROCK.asset.decimals;
        s.history.push([at, toUnits(p, d)]);
        if (price !== undefined) s.tvlHistory.push([at, toUnits(v, d) * price]);
      }
      for (const t of BLOCKHOUSE_ROYCO.tranches) {
        const row = res.get(t.key);
        const per = claimsOf(ok(row?.perShare));
        const total = claimsOf(ok(row?.total));
        const ts = add.get(t.key)!;
        if (!per || !total || BigInt(per.nav) === 0n) ts.gaps.push(day);
        else {
          ts.history.push([at, toUnits(BigInt(per.nav), 18)]);
          if (price !== undefined) ts.tvlHistory.push([at, toUnits(BigInt(total.nav), 18) * price]);
        }
      }
      hi = { number: block + 1, timestamp: target + 1 };
    } catch (err) {
      o.log(
        `history ${new Date(day).toISOString().slice(0, 10)} failed: ${String(err).slice(0, 160)}`,
      );
      pendingDays += 1;
    }
  }

  const keepFrom = now - (KEEP_DAYS + 1) * DAY_MS;
  const merge = (have: [number, number][], more: [number, number][]) => {
    const byDay = new Map<number, [number, number]>();
    for (const p of [...have, ...more]) if (p[0] >= keepFrom && p[1] > 0) byDay.set(dayOf(p[0]), p);
    return [...byDay.values()].toSorted((a, b) => a[0] - b[0]);
  };
  const series = (k: string) => {
    const was = prevSeries.get(k);
    const more = add.get(k)!;
    const have = new Set(more.history.map(([t]) => dayOf(t)));
    return {
      history: merge(was?.history ?? [], more.history),
      tvlHistory: merge(was?.tvlHistory ?? [], more.tvlHistory),
      // A day read now replaces an older gap for it.
      gaps: [...new Set([...(was?.gaps ?? []), ...more.gaps])]
        .filter((d) => d >= keepFrom && !have.has(d))
        .toSorted((a, b) => a - b),
    };
  };

  const at = { block: Number(pinned.number), blockAt };
  const baseReads = readsFrom(head.get('base'));
  const base =
    baseReads.contractValue === null
      ? null
      : {
          ...toParetoVault(BLOCKHOUSE_BEDROCK, baseReads, at, usd, series('base')),
          slug: blockhouseSlug(BLOCKHOUSE_BEDROCK.key),
        };
  if (!base) errors.push('bedrock: getContractValue failed');
  const market = toRoycoMarket(marketReadsFrom(head.get('market')));
  const tranches = BLOCKHOUSE_ROYCO.tranches.flatMap((t) => {
    const r = trancheReadsFrom(head.get(t.key));
    // Kept with no NAV when the reads revert: the market's oracle refuses a Bedrock price older
    // than its limit, and the tranche still exists.
    if (r.totalAssets === null || r.perShare === null)
      errors.push(
        `${t.key}: totalAssets or convertToAssets failed${market.priceStale ? ' (oracle: stale Bedrock price)' : ''}`,
      );
    return [toRoycoTranche(t, r, at, usd, series(t.key))];
  });

  const snapshot = blockhouseSnapshotSchema.parse({
    fetchedAt: new Date(now).toISOString(),
    base,
    market,
    tranches,
    pendingDays,
    errors,
  } satisfies BlockhouseSnapshot);
  return { snapshot, pendingDays };
}

export class BlockhouseVaultsPipeline extends Pipeline {
  readonly name = 'blockhouse-vaults';
  readonly intervalMs = 15 * 60_000;
  private pending = 0;

  constructor(
    deps: PipelineDeps,
    private readonly pool: RpcPool,
  ) {
    super(deps);
  }

  override nextDelayMs(): number {
    return this.pending > 0 ? 10 * 60_000 : this.intervalMs;
  }

  async poll(): Promise<void> {
    if (this.pending === 0 && (await this.snapshotAgeMs(BLOCKHOUSE_VAULTS_SOURCE)) < MIN_AGE_MS)
      return;
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, BLOCKHOUSE_VAULTS_SOURCE))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    const parsed = row ? blockhouseSnapshotSchema.safeParse(row.payload) : null;
    const { snapshot, pendingDays } = await collectBlockhouseSnapshot({
      pool: this.pool,
      prev: parsed?.success ? parsed.data : null,
      log: (m) => this.logger.warn({ pipeline: this.name }, m),
    });
    this.pending = pendingDays;
    await this.db
      .insert(apiSnapshots)
      .values({ source: BLOCKHOUSE_VAULTS_SOURCE, status: 200, payload: snapshot });
    this.logger.info(
      {
        pipeline: this.name,
        base: snapshot.base !== null,
        tranches: snapshot.tranches.length,
        pendingDays,
        errors: snapshot.errors.length,
      },
      'snapshot stored',
    );
  }
}

/**
 * Dry run, no database: `bun apps/indexer/src/pipelines/blockhouse-vaults.ts [out.json]`. Resumes
 * from the output file when it exists, so repeated runs complete the backfill.
 */
if (import.meta.main) {
  const out = process.argv[2] ?? '/tmp/blockhouse-vaults.json';
  const file = Bun.file(out);
  const prev = (await file.exists())
    ? (blockhouseSnapshotSchema.safeParse(await file.json()).data ?? null)
    : null;
  const { snapshot, pendingDays } = await collectBlockhouseSnapshot({
    pool: rpcPool(CHAIN_ID, logger),
    prev,
    log: (m) => console.error('warn:', m),
    backfillDaysPerRun: Number(process.env.BACKFILL_DAYS ?? BACKFILL_DAYS_PER_RUN),
  });
  await Bun.write(out, JSON.stringify(snapshot, null, 2) + '\n');
  console.error(
    `wrote ${out}: base ${snapshot.base ? 'read' : 'missing'}, tranches ${snapshot.tranches.length}, pending days ${pendingDays}, errors ${snapshot.errors.length}`,
  );
}
