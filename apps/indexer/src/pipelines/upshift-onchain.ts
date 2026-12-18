import {
  DAY_MS,
  UPSHIFT_HISTORY_DAYS,
  UPSHIFT_ONCHAIN_CHECKED_AT,
  UPSHIFT_PRICE_EXTRA_DIGITS,
  historyCoveredFrom,
  toUpshiftOnchain,
  upshiftFamilyOf,
  upshiftSharePrice,
  utcDayStart,
  type FallbackPrice,
  type UpshiftFamily,
  type UpshiftHeadReads,
  type UpshiftOnchain,
  type UpshiftOnchainRun,
  type UpshiftSnapshot,
  type UpshiftVault,
} from '@bearing/core';
import { parseAbi, type PublicClient } from 'viem';
import type { RpcPool } from '../rpc/pool';
import { forEachDayBlock, pinnedBlock } from './daily-blocks';
import { multicallAt } from './onchain-vaults';

/**
 * Contract reads of Upshift's EVM vaults on chains we have an RPC pool for (see
 * packages/core/src/upshift-onchain.ts for what each getter means). Per chain: the pinned block,
 * two multicalls (the vault getters, then the share token and asset metadata), the EIP-1967
 * implementation of each proxy (once a day), and a paced slice of the daily share-price backfill,
 * newest missing day first, resumed from the previous snapshot. A vault that reverts on a day
 * (not deployed yet) gets a gap for that day; a day the RPC fails on is retried next run.
 */

const vaultAbi = parseAbi([
  'function lpTokenAddress() view returns (address)',
  'function asset() view returns (address)',
  'function getSharePrice() view returns (uint256)',
  'function getTotalAssets() view returns (uint256)',
  'function totalAssets() view returns (uint256)',
  'function totalSupply() view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
  'function convertToAssets(uint256) view returns (uint256)',
  'function assetsUpdatedOn() view returns (uint256)',
  'function depositCap() view returns (uint256)',
  'function maxSupply() view returns (uint256)',
  'function maxDepositAmount() view returns (uint256)',
  'function maxWithdrawalAmount() view returns (uint256)',
  'function depositsPaused() view returns (bool)',
  'function withdrawalsPaused() view returns (bool)',
  'function lagDuration() view returns (uint256)',
  'function managementFeePercent() view returns (uint256)',
  'function performanceFeeRate() view returns (uint256)',
  'function withdrawalFee() view returns (uint256)',
  'function instantRedemptionFee() view returns (uint256)',
]);

const HEAD_GETTERS = [
  'lpTokenAddress',
  'asset',
  'getSharePrice',
  'getTotalAssets',
  'totalAssets',
  'totalSupply',
  'decimals',
  'symbol',
  'assetsUpdatedOn',
  'depositCap',
  'maxSupply',
  'maxDepositAmount',
  'maxWithdrawalAmount',
  'depositsPaused',
  'withdrawalsPaused',
  'lagDuration',
  'managementFeePercent',
  'performanceFeeRate',
  'withdrawalFee',
  'instantRedemptionFee',
] as const;

/** keccak256('eip1967.proxy.implementation') - 1. */
const IMPLEMENTATION_SLOT =
  '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc' as const;
const IMPLEMENTATION_TTL_MS = DAY_MS;
const KEEP_DAYS = UPSHIFT_HISTORY_DAYS + 5;

type Hex = `0x${string}`;
type Call = { address: Hex; abi: typeof vaultAbi; functionName: string; args?: readonly unknown[] };
type Res = { status: 'success'; result: unknown } | { status: 'failure'; error: unknown };
const ok = (r: Res | undefined) => (r?.status === 'success' ? r.result : undefined);

/** Implementation per `${chainId}:${vault}`, with when it was read. Kept across runs. */
export type ImplementationCache = Map<string, { implementation: string | null; at: number }>;

export interface UpshiftOnchainOptions {
  pools: ReadonlyMap<number, Pick<RpcPool, 'call'>>;
  vaults: UpshiftVault[];
  prev: UpshiftSnapshot | null;
  fallback: ReadonlyMap<string, FallbackPrice>;
  log: (msg: string) => void;
  now?: number;
  backfillDaysPerRun?: number;
  implementations?: ImplementationCache;
}

/** One vault to read: its key, address, start day and the previous on-chain block. */
interface Target {
  key: string;
  address: Hex;
  startDay: number | null;
  prev: UpshiftOnchain | null;
}

const keyOf = (chainId: number, address: string) => `${chainId}:${address.toLowerCase()}`;

/** Reads every EVM vault on a chain in `pools`. Never throws for one vault or one chain. */
export async function readUpshiftOnchain(o: UpshiftOnchainOptions): Promise<{
  byKey: Map<string, UpshiftOnchain>;
  run: UpshiftOnchainRun;
}> {
  const now = o.now ?? Date.now();
  const perRun = o.backfillDaysPerRun ?? 30;
  const cache = o.implementations ?? new Map();
  const errors: string[] = [];
  const blocks: UpshiftOnchainRun['blocks'] = {};
  const byKey = new Map<string, UpshiftOnchain>();
  let pendingDays = 0;
  const prevOf = new Map(
    (o.prev?.vaults ?? []).flatMap((v) =>
      v.onchain ? [[keyOf(v.chainId, v.address), v.onchain] as const] : [],
    ),
  );
  const evm = o.vaults.filter((v) => v.kind === 'evm' && o.pools.has(v.chainId));
  for (const [chainId, group] of Map.groupBy(evm, (v) => v.chainId)) {
    const pool = o.pools.get(chainId)!;
    const targets: Target[] = group.map((v) => {
      const start = v.startDate ? Date.parse(`${v.startDate}T00:00:00Z`) : NaN;
      return {
        key: keyOf(chainId, v.address),
        address: v.address as Hex,
        startDay: Number.isFinite(start) ? utcDayStart(start) : null,
        prev: prevOf.get(keyOf(chainId, v.address)) ?? null,
      };
    });
    try {
      const pinned = await pinnedBlock(pool, now, (m) => errors.push(`chain ${chainId}: ${m}`));
      const block = Number(pinned.number);
      const blockMs = Number(pinned.timestamp) * 1000;
      blocks[String(chainId)] = { number: block, time: new Date(blockMs).toISOString() };

      // 1. Every getter of both families; what does not exist reverts and is left out.
      const first = await multicallAt(
        pool as RpcPool,
        pinned.number,
        new Map(
          targets.map((t) => [
            t.key,
            Object.fromEntries(
              HEAD_GETTERS.map((f) => [
                f,
                { address: t.address, abi: vaultAbi, functionName: f } satisfies Call,
              ]),
            ),
          ]),
        ),
      );
      const reads = new Map<string, UpshiftHeadReads & { family: UpshiftFamily | null }>();
      for (const t of targets) {
        const r = first.get(t.key) ?? {};
        const big = (f: string) => ok(r[f]) as bigint | undefined;
        const lp = ok(r.lpTokenAddress) as string | undefined;
        const head: UpshiftHeadReads = {
          lpTokenAddress: lp && !/^0x0+$/.test(lp) ? lp : undefined,
          asset: ok(r.asset) as string | undefined,
          getSharePrice: big('getSharePrice'),
          getTotalAssets: big('getTotalAssets'),
          totalAssets: big('totalAssets'),
          assetsUpdatedOn: big('assetsUpdatedOn'),
          depositCap: big('depositCap'),
          maxSupply: big('maxSupply'),
          maxDepositAmount: big('maxDepositAmount'),
          maxWithdrawalAmount: big('maxWithdrawalAmount'),
          depositsPaused: ok(r.depositsPaused) as boolean | undefined,
          withdrawalsPaused: ok(r.withdrawalsPaused) as boolean | undefined,
          lagDuration: big('lagDuration'),
          managementFeePercent: big('managementFeePercent'),
          performanceFeeRate: big('performanceFeeRate'),
          withdrawalFee: big('withdrawalFee'),
          instantRedemptionFee: big('instantRedemptionFee'),
        };
        // A lending pool is its own share token: its totalSupply, decimals and symbol.
        if (!head.lpTokenAddress) {
          head.totalSupply = big('totalSupply');
          const d = ok(r.decimals) as number | undefined;
          head.shareDecimals = d === undefined ? undefined : Number(d);
          head.shareSymbol = ok(r.symbol) as string | undefined;
        }
        reads.set(t.key, { ...head, family: null });
      }

      // 2. Share token and asset metadata, and a lending pool's convertToAssets.
      const second = new Map<string, Record<string, Call>>();
      for (const t of targets) {
        const h = reads.get(t.key)!;
        const c: Record<string, Call> = {};
        if (h.lpTokenAddress) {
          const lp = h.lpTokenAddress as Hex;
          c.supply = { address: lp, abi: vaultAbi, functionName: 'totalSupply' };
          c.decimals = { address: lp, abi: vaultAbi, functionName: 'decimals' };
          c.symbol = { address: lp, abi: vaultAbi, functionName: 'symbol' };
        } else if (h.shareDecimals !== undefined) {
          c.convert = {
            address: t.address,
            abi: vaultAbi,
            functionName: 'convertToAssets',
            args: [10n ** BigInt(h.shareDecimals + UPSHIFT_PRICE_EXTRA_DIGITS)],
          };
        }
        if (h.asset) {
          c.assetDecimals = { address: h.asset as Hex, abi: vaultAbi, functionName: 'decimals' };
          c.assetSymbol = { address: h.asset as Hex, abi: vaultAbi, functionName: 'symbol' };
        }
        second.set(t.key, c);
      }
      const meta = await multicallAt(pool as RpcPool, pinned.number, second);
      for (const t of targets) {
        const h = reads.get(t.key)!;
        const r = meta.get(t.key) ?? {};
        if (h.lpTokenAddress) {
          h.totalSupply = ok(r.supply) as bigint | undefined;
          const d = ok(r.decimals) as number | undefined;
          h.shareDecimals = d === undefined ? undefined : Number(d);
          h.shareSymbol = ok(r.symbol) as string | undefined;
        } else h.convertToAssets = ok(r.convert) as bigint | undefined;
        const ad = ok(r.assetDecimals) as number | undefined;
        h.assetDecimals = ad === undefined ? undefined : Number(ad);
        h.assetSymbol = ok(r.assetSymbol) as string | undefined;
        h.family = upshiftFamilyOf(h);
      }

      // 3. Implementation behind each proxy, once a day.
      for (const t of targets) {
        const hit = cache.get(t.key);
        if (hit && now - hit.at < IMPLEMENTATION_TTL_MS) continue;
        try {
          const raw = (await pool.call('any', (c: PublicClient) =>
            c.getStorageAt({ address: t.address, slot: IMPLEMENTATION_SLOT }),
          )) as string | undefined;
          const impl = raw && BigInt(raw) !== 0n ? `0x${raw.slice(-40)}`.toLowerCase() : null;
          cache.set(t.key, { implementation: impl, at: now });
        } catch (err) {
          errors.push(`${t.key}: implementation not read: ${String(err).slice(0, 120)}`);
        }
      }

      // 4. Daily share price, newest missing day first.
      const today = utcDayStart(now);
      const window = Array.from({ length: UPSHIFT_HISTORY_DAYS + 1 }, (_, i) => today - i * DAY_MS);
      const need = new Map<number, Target[]>();
      for (const t of targets) {
        if (!reads.get(t.key)!.family) continue;
        const have = new Set((t.prev?.history ?? []).map(([at]) => utcDayStart(at)));
        // A history point is stamped with its block, just before 00:00: the day it stands for
        // is the next one.
        const pointDays = new Set([...have].map((d) => d + DAY_MS));
        const gaps = new Set(t.prev?.historyGaps ?? []);
        for (const d of window)
          if (!pointDays.has(d) && !gaps.has(d) && (t.startDay === null || d >= t.startDay))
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
            new Map(ts.map((t) => [t.key, historyCalls(reads.get(t.key)!, t.address)])),
          );
          for (const t of ts) {
            const h = reads.get(t.key)!;
            const r = res.get(t.key) ?? {};
            const price = upshiftSharePrice(
              h.family!,
              {
                getSharePrice: ok(r.getSharePrice) as bigint | undefined,
                getTotalAssets: ok(r.getTotalAssets) as bigint | undefined,
                totalAssets: ok(r.totalAssets) as bigint | undefined,
                convertToAssets: ok(r.convert) as bigint | undefined,
                totalSupply: ok(r.supply) as bigint | undefined,
              },
              h.assetDecimals ?? 18,
              h.shareDecimals ?? 18,
            );
            if (price === null || !Number.isFinite(price) || price <= 0)
              gapsNew.set(t.key, [...(gapsNew.get(t.key) ?? []), day]);
            else points.set(t.key, [...(points.get(t.key) ?? []), [atMs, price]]);
          }
        },
        (day, err) => {
          pendingDays += 1;
          o.log(
            `upshift: chain ${chainId}: history ${new Date(day).toISOString().slice(0, 10)} failed: ${String(err).slice(0, 160)}`,
          );
        },
      );

      for (const t of targets) {
        const h = reads.get(t.key)!;
        if (!h.family) {
          errors.push(`${t.key}: answers neither lpTokenAddress() nor convertToAssets()`);
          continue;
        }
        const keepFrom = now - KEEP_DAYS * DAY_MS;
        const merged = new Map<number, [number, number]>();
        for (const p of [...(t.prev?.history ?? []), ...(points.get(t.key) ?? [])])
          if (p[0] >= keepFrom && p[1] > 0) merged.set(utcDayStart(p[0]), p);
        const history = [...merged.values()].toSorted((a, b) => a[0] - b[0]);
        const gaps = [...new Set([...(t.prev?.historyGaps ?? []), ...(gapsNew.get(t.key) ?? [])])]
          .filter((d) => d >= keepFrom)
          .toSorted((a, b) => a - b);
        const covered = historyCoveredFrom(
          new Set(history.map(([at]) => utcDayStart(at) + DAY_MS)),
          new Set(gaps),
          today,
          t.startDay,
          UPSHIFT_HISTORY_DAYS,
        );
        const asset = h.asset?.toLowerCase();
        const fb = asset ? o.fallback.get(`${chainId}:${asset}`) : undefined;
        const reading = toUpshiftOnchain(h.family, h, {
          vault: t.address,
          chainId,
          implementation: cache.get(t.key)?.implementation ?? null,
          block,
          blockAt: new Date(blockMs).toISOString(),
          assetUsd: fb ? { price: fb.price, source: fb.source, at: fb.at } : null,
          history,
          historyGaps: gaps,
          historyFrom: covered,
        });
        for (const e of reading.errors) errors.push(`${t.key}: ${e}`);
        byKey.set(t.key, reading);
      }
    } catch (err) {
      errors.push(`chain ${chainId}: read failed: ${String(err).slice(0, 200)}`);
      // Keep the previous reading of each vault rather than drop it for one failed run.
      for (const t of targets) if (t.prev) byKey.set(t.key, t.prev);
    }
  }
  return {
    byKey,
    run: { checkedAt: UPSHIFT_ONCHAIN_CHECKED_AT, blocks, pendingDays, errors },
  };
}

/** The calls behind a day's share price, per family. */
function historyCalls(
  h: UpshiftHeadReads & { family: UpshiftFamily | null },
  vault: Hex,
): Record<string, Call> {
  if (h.family === 'tokenized-vault')
    return {
      getSharePrice: { address: vault, abi: vaultAbi, functionName: 'getSharePrice' },
      getTotalAssets: { address: vault, abi: vaultAbi, functionName: 'getTotalAssets' },
      supply: { address: h.lpTokenAddress as Hex, abi: vaultAbi, functionName: 'totalSupply' },
    };
  return {
    convert: {
      address: vault,
      abi: vaultAbi,
      functionName: 'convertToAssets',
      args: [10n ** BigInt((h.shareDecimals ?? 18) + UPSHIFT_PRICE_EXTRA_DIGITS)],
    },
    totalAssets: { address: vault, abi: vaultAbi, functionName: 'totalAssets' },
    supply: { address: vault, abi: vaultAbi, functionName: 'totalSupply' },
  };
}
