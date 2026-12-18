import {
  DAY_MS,
  EMBER_HISTORY_DAYS,
  EMBER_ONCHAIN_CHECKED_AT,
  emberPriceKeys,
  emberPriceOfRate,
  historyCoveredFrom,
  toEmberChainOnchain,
  utcDayStart,
  type EmberChainOnchain,
  type EmberHeadReads,
  type EmberSnapshot,
  type EmberVault,
  type EmberVaultOnchain,
  type FallbackPrice,
} from '@bearing/core';
import { parseAbi, type PublicClient } from 'viem';
import type { RpcPool } from '../rpc/pool';
import { forEachDayBlock, pinnedBlock } from './daily-blocks';
import { multicallAt } from './onchain-vaults';
import type { ImplementationCache } from './upshift-onchain';

/**
 * Contract reads of Ember's vaults on EVM chains we have an RPC pool for (see
 * packages/core/src/ember-onchain.ts). Per chain: the pinned block, two multicalls (the vault
 * getters, then each deposit coin's decimals), the EIP-1967 implementation (once a day), and a
 * paced slice of the daily rate backfill on each vault's largest chain we read, newest missing day
 * first, resumed from the previous snapshot.
 */

const vaultAbi = parseAbi([
  'function asset() view returns (address)',
  'function decimals() view returns (uint8)',
  'function totalSupply() view returns (uint256)',
  'function totalAssets() view returns (uint256)',
  'function maxTVL() view returns (uint256)',
  'function netBridgedOutShares() view returns (int256)',
  'function enforcesWithdrawAllowList() view returns (bool)',
  'function rate() view returns (uint256 value, uint256 maxRateChangePerUpdate, uint256 rateUpdateInterval, uint256 lastUpdatedAt)',
  'function platformFee() view returns (uint256 accrued, uint256 lastChargedAt, uint256 platformFeePercentage)',
  'function pauseStatus() view returns (bool deposits, bool withdrawals, bool privilegedOperations)',
  'function vaultValidator() view returns (address)',
  'function withdrawalFee(address vault) view returns ((uint256 permanentFeePercentage, uint256 timeBasedFeePercentage, uint256 timeBasedFeeThreshold))',
  'function depositAllowListCount(address vault) view returns (uint256)',
]);
const GETTERS = [
  'asset',
  'decimals',
  'totalSupply',
  'totalAssets',
  'maxTVL',
  'netBridgedOutShares',
  'enforcesWithdrawAllowList',
  'rate',
  'platformFee',
  'pauseStatus',
  'vaultValidator',
] as const;

const IMPLEMENTATION_SLOT =
  '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc' as const;
const KEEP_DAYS = EMBER_HISTORY_DAYS + 5;

type Hex = `0x${string}`;
type Call = { address: Hex; abi: typeof vaultAbi; functionName: string; args?: readonly unknown[] };
type Res = { status: 'success'; result: unknown } | { status: 'failure'; error: unknown };
const ok = (r: Res | undefined) => (r?.status === 'success' ? r.result : undefined);

export interface EmberOnchainOptions {
  pools: ReadonlyMap<number, Pick<RpcPool, 'call'>>;
  vaults: EmberVault[];
  prev: EmberSnapshot | null;
  fallback: ReadonlyMap<string, FallbackPrice>;
  log: (msg: string) => void;
  now?: number;
  backfillDaysPerRun?: number;
  implementations?: ImplementationCache;
}

/** viem gives a struct as an object; a tuple for the core reader. */
function withdrawalFeeTuple(r: unknown): readonly [bigint, bigint, bigint] | undefined {
  const w = r as
    | {
        permanentFeePercentage?: bigint;
        timeBasedFeePercentage?: bigint;
        timeBasedFeeThreshold?: bigint;
      }
    | undefined;
  if (typeof w?.permanentFeePercentage !== 'bigint') return undefined;
  return [w.permanentFeePercentage, w.timeBasedFeePercentage ?? 0n, w.timeBasedFeeThreshold ?? 0n];
}

const chainKey = (chainId: number, address: string) => `${chainId}:${address.toLowerCase()}`;

/**
 * Per-chain readings by `${chainId}:${vault address}` and the vault-level series by symbol.
 * Never throws for one vault or one chain.
 */
export async function readEmberOnchain(o: EmberOnchainOptions): Promise<{
  chains: Map<string, EmberChainOnchain>;
  series: Map<string, EmberVaultOnchain>;
  run: NonNullable<EmberSnapshot['onchain']>;
}> {
  const now = o.now ?? Date.now();
  const perRun = o.backfillDaysPerRun ?? 40;
  const cache = o.implementations ?? new Map();
  const errors: string[] = [];
  const blocks: NonNullable<EmberSnapshot['onchain']>['blocks'] = {};
  const chains = new Map<string, EmberChainOnchain>();
  const series = new Map<string, EmberVaultOnchain>();
  let pendingDays = 0;
  const prevVault = new Map((o.prev?.vaults ?? []).map((v) => [v.symbol, v]));
  const prevChain = new Map(
    (o.prev?.vaults ?? []).flatMap((v) =>
      v.chains.flatMap((c) => (c.onchain ? [[chainKey(c.chainId, c.address), c.onchain]] : [])),
    ),
  );
  // The chain whose rate is the vault's series: its largest chain (by Ember's per-chain deposits)
  // that we read.
  const main = new Map<string, { chainId: number; address: string }>();
  for (const v of o.vaults) {
    const c = v.chains.find((x) => o.pools.has(x.chainId));
    if (c) main.set(v.symbol, { chainId: c.chainId, address: c.address });
  }
  const byChain = new Map<number, { key: string; address: Hex; symbol: string }[]>();
  for (const v of o.vaults)
    for (const c of v.chains)
      if (o.pools.has(c.chainId))
        byChain.set(c.chainId, [
          ...(byChain.get(c.chainId) ?? []),
          { key: chainKey(c.chainId, c.address), address: c.address as Hex, symbol: v.symbol },
        ]);

  for (const [chainId, targets] of byChain) {
    const pool = o.pools.get(chainId)!;
    try {
      const pinned = await pinnedBlock(pool, now, (m) => errors.push(`chain ${chainId}: ${m}`));
      const block = Number(pinned.number);
      const blockMs = Number(pinned.timestamp) * 1000;
      blocks[String(chainId)] = { number: block, time: new Date(blockMs).toISOString() };
      const first = await multicallAt(
        pool as RpcPool,
        pinned.number,
        new Map(
          targets.map((t) => [
            t.key,
            Object.fromEntries(
              GETTERS.map((f) => [
                f,
                { address: t.address, abi: vaultAbi, functionName: f } satisfies Call,
              ]),
            ),
          ]),
        ),
      );
      const assets = new Map<string, Hex>();
      for (const t of targets) {
        const a = ok(first.get(t.key)?.asset) as string | undefined;
        if (a) assets.set(a.toLowerCase(), a as Hex);
      }
      // Deposit coin decimals, and the redemption fee and deposit allow-list the vault's
      // validator keeps for it.
      const dec = await multicallAt(
        pool as RpcPool,
        pinned.number,
        new Map<string, Record<string, Call>>([
          ...[...assets].map(
            ([k, a]) =>
              [
                k,
                {
                  decimals: { address: a, abi: vaultAbi, functionName: 'decimals' } satisfies Call,
                },
              ] as const,
          ),
          ...targets.flatMap((t) => {
            const v = ok(first.get(t.key)?.vaultValidator) as Hex | undefined;
            if (!v || /^0x0+$/.test(v)) return [];
            return [
              [
                `validator:${t.key}`,
                {
                  fee: {
                    address: v,
                    abi: vaultAbi,
                    functionName: 'withdrawalFee',
                    args: [t.address],
                  } satisfies Call,
                  allow: {
                    address: v,
                    abi: vaultAbi,
                    functionName: 'depositAllowListCount',
                    args: [t.address],
                  } satisfies Call,
                },
              ] as const,
            ];
          }),
        ]),
      );
      for (const t of targets) {
        if (cache.get(t.key) && now - cache.get(t.key)!.at < DAY_MS) continue;
        try {
          const raw = (await pool.call('any', (c: PublicClient) =>
            c.getStorageAt({ address: t.address, slot: IMPLEMENTATION_SLOT }),
          )) as string | undefined;
          cache.set(t.key, {
            implementation: raw && BigInt(raw) !== 0n ? `0x${raw.slice(-40)}`.toLowerCase() : null,
            at: now,
          });
        } catch (err) {
          errors.push(`${t.key}: implementation not read: ${String(err).slice(0, 120)}`);
        }
      }
      for (const t of targets) {
        const r = first.get(t.key) ?? {};
        const asset = (ok(r.asset) as string | undefined)?.toLowerCase();
        const ad = asset ? (ok(dec.get(asset)?.decimals) as number | undefined) : undefined;
        const sd = ok(r.decimals) as number | undefined;
        const rate = ok(r.rate) as readonly [bigint, bigint, bigint, bigint] | undefined;
        const fee = ok(r.platformFee) as readonly [bigint, bigint, bigint] | undefined;
        const reads: EmberHeadReads = {
          asset,
          assetDecimals: ad === undefined ? undefined : Number(ad),
          shareDecimals: sd === undefined ? undefined : Number(sd),
          totalSupply: ok(r.totalSupply) as bigint | undefined,
          totalAssets: ok(r.totalAssets) as bigint | undefined,
          rate: rate?.[0],
          rateUpdatedAtMs: rate?.[3],
          maxTVL: ok(r.maxTVL) as bigint | undefined,
          netBridgedOutShares: ok(r.netBridgedOutShares) as bigint | undefined,
          pause: ok(r.pauseStatus) as readonly [boolean, boolean, boolean] | undefined,
          withdrawAllowList: ok(r.enforcesWithdrawAllowList) as boolean | undefined,
          platformFeePercentage: fee?.[2],
          withdrawalFee: withdrawalFeeTuple(ok(dec.get(`validator:${t.key}`)?.fee)),
          depositAllowListCount: ok(dec.get(`validator:${t.key}`)?.allow) as bigint | undefined,
        };
        const fbKey = asset
          ? emberPriceKeys(chainId, asset).find((k) => o.fallback.has(k))
          : undefined;
        const fb = fbKey ? o.fallback.get(fbKey) : undefined;
        const reading = toEmberChainOnchain(reads, {
          chainId,
          implementation: cache.get(t.key)?.implementation ?? null,
          block,
          blockAt: new Date(blockMs).toISOString(),
          assetUsd: fb ? { price: fb.price, source: fb.source, at: fb.at } : null,
        });
        for (const e of reading.errors) errors.push(`${t.symbol} ${t.key}: ${e}`);
        chains.set(t.key, reading);
      }

      // Daily rate of the vaults whose series is read on this chain.
      const today = utcDayStart(now);
      const window = Array.from({ length: EMBER_HISTORY_DAYS + 1 }, (_, i) => today - i * DAY_MS);
      const mine = targets.filter((t) => {
        const m = main.get(t.symbol);
        return m?.chainId === chainId && m.address.toLowerCase() === t.address.toLowerCase();
      });
      const startOf = (symbol: string) => {
        const at = o.vaults.find((v) => v.symbol === symbol)?.createdAt;
        return at ? utcDayStart(Date.parse(at)) : null;
      };
      const prevSeries = (symbol: string) => {
        const p = prevVault.get(symbol)?.onchain;
        const m = main.get(symbol)!;
        // The series restarts when its chain changes: two chains' rates are not one series.
        return p && p.chainId === m.chainId && p.address === m.address.toLowerCase() ? p : null;
      };
      const need = new Map<number, typeof mine>();
      for (const t of mine) {
        const p = prevSeries(t.symbol);
        const have = new Set((p?.history ?? []).map(([at]) => utcDayStart(at) + DAY_MS));
        const gaps = new Set(p?.historyGaps ?? []);
        const start = startOf(t.symbol);
        for (const d of window)
          if (!have.has(d) && !gaps.has(d) && (start === null || d >= start))
            need.set(d, [...(need.get(d) ?? []), t]);
      }
      const todo = [...need.keys()].toSorted((a, b) => b - a);
      pendingDays += Math.max(0, todo.length - perRun);
      const points = new Map<string, [number, number][]>();
      const gapsNew = new Map<string, number[]>();
      await forEachDayBlock(
        pool,
        chainId,
        pinned,
        todo.slice(0, perRun),
        async (day, at, atMs) => {
          const ts = need.get(day)!;
          const res = await multicallAt(
            pool as RpcPool,
            BigInt(at),
            new Map(
              ts.map((t) => [
                t.symbol,
                {
                  rate: { address: t.address, abi: vaultAbi, functionName: 'rate' } satisfies Call,
                },
              ]),
            ),
          );
          for (const t of ts) {
            const r = ok(res.get(t.symbol)?.rate) as readonly bigint[] | undefined;
            const price = emberPriceOfRate(r?.[0]);
            if (price === null) gapsNew.set(t.symbol, [...(gapsNew.get(t.symbol) ?? []), day]);
            else points.set(t.symbol, [...(points.get(t.symbol) ?? []), [atMs, price]]);
          }
        },
        (day, err) => {
          pendingDays += 1;
          o.log(
            `ember: chain ${chainId}: history ${new Date(day).toISOString().slice(0, 10)} failed: ${String(err).slice(0, 160)}`,
          );
        },
      );
      const keepFrom = now - KEEP_DAYS * DAY_MS;
      for (const t of mine) {
        const p = prevSeries(t.symbol);
        const merged = new Map<number, [number, number]>();
        for (const x of [...(p?.history ?? []), ...(points.get(t.symbol) ?? [])])
          if (x[0] >= keepFrom && x[1] > 0) merged.set(utcDayStart(x[0]), x);
        const history = [...merged.values()].toSorted((a, b) => a[0] - b[0]);
        const gaps = [...new Set([...(p?.historyGaps ?? []), ...(gapsNew.get(t.symbol) ?? [])])]
          .filter((d) => d >= keepFrom)
          .toSorted((a, b) => a - b);
        series.set(t.symbol, {
          chainId,
          address: t.address.toLowerCase(),
          history,
          historyGaps: gaps,
          historyFrom: historyCoveredFrom(
            new Set(history.map(([at]) => utcDayStart(at) + DAY_MS)),
            new Set(gaps),
            today,
            startOf(t.symbol),
            EMBER_HISTORY_DAYS,
          ),
        });
      }
    } catch (err) {
      errors.push(`chain ${chainId}: read failed: ${String(err).slice(0, 200)}`);
      // Keep the previous readings rather than drop them for one failed run.
      for (const t of targets) {
        const p = prevChain.get(t.key);
        if (p) chains.set(t.key, p);
        const s = prevVault.get(t.symbol)?.onchain;
        if (s && s.chainId === chainId && !series.has(t.symbol)) series.set(t.symbol, s);
      }
    }
  }
  return {
    chains,
    series,
    run: { checkedAt: EMBER_ONCHAIN_CHECKED_AT, blocks, pendingDays, errors },
  };
}
