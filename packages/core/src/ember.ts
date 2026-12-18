import { z } from 'zod';
import { SUI_CHAIN_ID } from './upshift';
import {
  emberChainOnchainSchema,
  emberOnchainRunSchema,
  emberVaultOnchainSchema,
} from './ember-onchain';

/**
 * Ember (ember.so): a platform that tokenizes funds and strategies run by outside vault managers
 * (Bitwise, Tulipa, Y10K, Axil…) and by Ember itself, on Ethereum, Sui, Base, Monad and Pharos.
 * Written by the indexer pipeline `ember-vaults` into api_snapshots (source EMBER_VAULTS_SOURCE).
 *
 * Source: Ember's public Vaults API, no key (https://vaults.api.prod.ember.so/api/v2/vaults, docs at
 * learn.ember.so/ember-protocol/api-docs, checked 2026-12-16). No rate limit is documented and none
 * was signalled in response headers.
 * - `GET /`: every vault, with the contract, deposit coin and deposits on each chain.
 * - `GET /share-price-history/{id}` and `/tvl-history/{id}`: one point per UTC day, newest first.
 *   The share price is in units of the deposit coin. The vault rate behind it (`rateE18`) is shares
 *   per coin, so 1e18 / rateE18 is the same price. Fees are already in it (core-concepts page).
 * - `GET /poc/{id}`: proof of capital, the wallets and protocol positions behind a vault. Read for
 *   two things: what the vault holds, and how much of it is shares of other Ember vaults, so totals
 *   can leave out dollars already counted there.
 *
 * What is not used as a yield: `reportedApy.targetApyE9` is a target, and `reportedApyE9` is before
 * the performance fee and on several vaults months old. Our APY is the change of the share price.
 * Several vaults reprice weekly, monthly or less often: while the price has not moved over a window,
 * that window says nothing about the yield, so it has no figure (see emberPriceMoved).
 *
 * Scaled integers: E9 fields divide by 1e9, E18 fields by 1e18. `weeklyPerformanceFeeBpsE9` is a
 * ratio in E9 despite its name: 150000000 is the 15% Ember's page for PPLUS shows.
 */

export const EMBER_VAULTS_SOURCE = 'ember:vaults';
export const EMBER_API = 'https://vaults.api.prod.ember.so/api/v2/vaults';
export const PHAROS_CHAIN_ID = 1672;
/** Receipt symbols are unique among listed vaults and are what Ember's own page URLs use. */
export const emberVaultSlug = (symbol: string) => `ember-${symbol.toLowerCase()}`;
export const emberAppUrl = (symbol: string) => `https://ember.so/earn/${symbol}`;

/** Chains as the API names them. Canton has no chain id of ours and no vault over the floor. */
export const EMBER_CHAIN_KEYS: Record<string, number> = {
  ethereum: 1,
  arbitrum: 42161,
  base: 8453,
  bsc: 56,
  monad: 143,
  pharos: PHAROS_CHAIN_ID,
  sui: SUI_CHAIN_ID,
};

// --- raw API -------------------------------------------------------------------------------

const str = z.string().nullish();
/** Counts come as strings, timestamps and decimals as numbers: either is read. */
const count = z.union([z.number(), z.string()]).nullish();
const toCount = (v: number | string | null | undefined) =>
  v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v);
const coinRaw = z.looseObject({ symbol: str, address: str, decimals: count });

const chainRaw = z.looseObject({
  address: z.string(),
  status: str,
  baseDepositCoin: coinRaw.nullish(),
  receiptCoin: coinRaw.nullish(),
  totalDeposits: str,
  totalDepositsInUsdE9: str,
  maxDepositsAllowed: str,
  isWithdrawalRestricted: z.boolean().nullish(),
  instantWithdrawConfig: z
    .array(
      z.looseObject({
        effectiveFeePercentageE18: str,
        feePercentageE18: str,
        holdbackPercentageE18: str,
        availableCapacityInUsdE9: str,
      }),
    )
    .nullish(),
});

export const emberVaultRawSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  vaultType: str,
  /** An ATOMIC pool and the tokenized vault around it name each other. */
  referenceVaultId: str,
  status: str,
  category: str,
  strategy: str,
  description: str,
  isPrivate: z.boolean().nullish(),
  isWithdrawalRestricted: z.boolean().nullish(),
  createdAt: count,
  activeDepositorsCount: count,
  managementFeePercentE18: str,
  weeklyPerformanceFeeBpsE9: str,
  redemptionFeePercentageE18: str,
  withdrawalPeriodDays: count,
  withdrawalPeriod: str,
  priceUpdatesFrequencyRemarks: str,
  rateE18: str,
  totalDepositsInUsdE9: str,
  managers: z.array(z.looseObject({ name: str, rank: count })).nullish(),
  tags: z.array(z.looseObject({ name: str })).nullish(),
  reportedApy: z
    .looseObject({ targetApyE9: str, reportedApyE9: str, rewardApyE9: str, updatedAt: str })
    .nullish(),
  detailsByChain: z.record(z.string(), chainRaw),
});
export type EmberVaultRaw = z.infer<typeof emberVaultRawSchema>;

export const emberPriceHistorySchema = z.array(
  z.looseObject({ timestamp: z.coerce.number(), sharePriceE9: z.string() }),
);
export const emberTvlHistorySchema = z.array(
  z.looseObject({ timestamp: z.coerce.number(), tvlUsdE9: z.string() }),
);
const assetRaw = z.looseObject({ address: str, side: str, valueUsdE9: str });
export const emberPocSchema = z.looseObject({
  generatedAt: count,
  systemNavUsdE9: str,
  wallets: z
    .looseObject({
      wallets: z
        .array(
          z.looseObject({
            protocols: z
              .array(
                z.looseObject({
                  name: str,
                  valueUsdE9: str,
                  assets: z.array(assetRaw).nullish(),
                }),
              )
              .nullish(),
            tokens: z.array(assetRaw).nullish(),
          }),
        )
        .nullish(),
    })
    .nullish(),
});
export type EmberPoc = z.infer<typeof emberPocSchema>;

// --- snapshot ------------------------------------------------------------------------------

const day = z.tuple([z.number(), z.number()]);

export const emberVaultSchema = z.object({
  /** Ember's UUID. */
  id: z.string(),
  /** Receipt token symbol; the page slug is emberVaultSlug(symbol). */
  symbol: z.string(),
  name: z.string(),
  /** Ember's one-line strategy and its own category for the vault. */
  strategy: z.string().nullable(),
  category: z.string().nullable(),
  description: z.string().nullable(),
  managers: z.array(z.string()),
  /** Ember marks the vault private (its flag or its "Private" tag). */
  isPrivate: z.boolean(),
  /** Tagged "Kyc_Required" by Ember. */
  kycRequired: z.boolean(),
  /** Tagged "Deprecated" by Ember. */
  deprecated: z.boolean(),
  /** Tagged "Withdrawal Disabled" by Ember. */
  withdrawalsDisabled: z.boolean(),
  /** Withdrawals go through an allow-list on at least one chain. */
  withdrawalAllowlist: z.boolean(),
  createdAt: z.string().nullable(),
  depositors: z.number().nullable(),
  deposit: z.object({ symbol: z.string() }),
  /** Largest deposits first. EVM addresses lowercased; Sui ids as given. */
  chains: z.array(
    z.object({
      chainId: z.number(),
      address: z.string(),
      /** Receipt token: the vault itself on EVM chains, a coin type on Sui. */
      token: z.string(),
      status: z.string().nullable(),
      tvlUsd: z.number(),
      depositAddress: z.string().nullable(),
      /** Deposits and their cap in the deposit coin. */
      totalAssets: z.number().nullable(),
      cap: z.number().nullable(),
      /** Contract reads on an EVM chain we have an RPC for; absent elsewhere (see ember-onchain.ts). */
      onchain: emberChainOnchainSchema.nullable().optional(),
    }),
  ),
  tvlUsd: z.number().nullable(),
  /** Deposit coin per share, from the rate the curator last set. */
  sharePrice: z.number().nullable(),
  /** Ratios; management fee is a year's. */
  performanceFee: z.number().nullable(),
  managementFee: z.number().nullable(),
  redemptionFee: z.number().nullable(),
  withdrawalDays: z.number().nullable(),
  withdrawalText: z.string().nullable(),
  priceUpdates: z.string().nullable(),
  targetApy: z.number().nullable(),
  /** Exit through Ember Atomic: share paid now, fee, and what it can take in USD. */
  instant: z
    .object({ fee: z.number(), holdback: z.number(), availableUsd: z.number().nullable() })
    .nullable(),
  /** Proof of capital: positions by protocol, largest first. Null when Ember publishes no report. */
  capital: z
    .object({
      at: z.string().nullable(),
      navUsd: z.number().nullable(),
      protocols: z.array(z.object({ name: z.string(), usd: z.number() })),
    })
    .nullable(),
  /**
   * USD of this vault's holdings that sit in other Ember vaults, by held symbol. A null symbol: the
   * report names Ember as the protocol and the coin deposited, not the vault.
   */
  heldInEmber: z.array(z.object({ symbol: z.string().nullable(), usd: z.number() })),
  /** Daily share price in the deposit coin and daily TVL in USD, [day ms, value], oldest first,
   * closed UTC days only. */
  history: z.array(day),
  tvlHistory: z.array(day),
  /**
   * Daily share price read on-chain, on the largest EVM chain of the vault we have an RPC for.
   * Absent for vaults on Sui, Pharos or Base only. `history` above stays Ember's API series.
   */
  onchain: emberVaultOnchainSchema.nullable().optional(),
});
export type EmberVault = z.infer<typeof emberVaultSchema>;

export const emberSnapshotSchema = z.object({
  fetchedAt: z.string(),
  /** Vaults in scope before the TVL floor: live, with a receipt token. */
  listed: z.number(),
  floorUsd: z.number(),
  vaults: z.array(emberVaultSchema),
  belowFloor: z.object({ vaults: z.number(), tvlUsd: z.number() }),
  /** The run's contract reads: blocks, history days still to read, errors. */
  onchain: emberOnchainRunSchema.optional(),
  /**
   * Which EVM vaults exist, from their VaultCreated logs (ember-discovery.ts): per chain the block
   * the scan reached; vaults found there that Ember's API does not list (not shown); API
   * deployments on those chains the scan did not find (left out).
   */
  discovery: z
    .object({
      chains: z.record(z.string(), z.object({ scannedTo: z.number(), head: z.number() })),
      notInApi: z.array(
        z.object({
          chainId: z.number(),
          address: z.string(),
          symbol: z.string(),
          name: z.string(),
          tvlUsd: z.number().nullable(),
        }),
      ),
      notOnChain: z.array(
        z.object({ chainId: z.number(), address: z.string(), symbol: z.string() }),
      ),
    })
    .optional(),
});
export type EmberSnapshot = z.infer<typeof emberSnapshotSchema>;

// --- pure helpers --------------------------------------------------------------------------

const clean = (s: string | null | undefined) => s?.trim() || null;
/** A scaled integer (or decimal string) to a number; null when absent or not a number. */
export function emberScaled(v: string | null | undefined, decimals: number): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v) / 10 ** decimals;
  return Number.isFinite(n) ? n : null;
}
const hasTag = (raw: EmberVaultRaw, tag: RegExp) =>
  (raw.tags ?? []).some((t) => tag.test(t.name ?? ''));

/** Ember writes cbBTC in capitals. */
const COIN_NAME: Record<string, string> = { CBBTC: 'cbBTC' };

export const emberTvl = (raw: Pick<EmberVaultRaw, 'totalDepositsInUsdE9'>) =>
  emberScaled(raw.totalDepositsInUsdE9, 9);

/**
 * USD in the vault from contract reads: the sum over the chains it lives on (open, or closed and
 * still holding deposits) when every one of them was read and priced, else null.
 */
export function emberChainTvl(v: Pick<EmberVault, 'chains'>): number | null {
  const open = v.chains.filter((c) => c.status === 'active' || c.tvlUsd > 0);
  const lives = open.length ? open : v.chains;
  return lives.every((c) => c.onchain?.tvlUsd != null)
    ? lives.reduce((s, c) => s + c.onchain!.tvlUsd!, 0)
    : null;
}

/**
 * Listed here: live vaults with a receipt token. Ember's ATOMIC type is left out: it is the pool
 * inside the tokenized "Ember Atomic" vault, the same dollars under a second entry. Beta vaults are
 * not open products yet.
 */
export const emberInScope = (raw: EmberVaultRaw) =>
  raw.status === 'active' && raw.vaultType !== 'ATOMIC' && emberSymbol(raw) !== null;

/** Receipt symbol, the same on every chain of a vault. */
export const emberSymbol = (raw: EmberVaultRaw): string | null =>
  Object.values(raw.detailsByChain)
    .map((c) => clean(c.receiptCoin?.symbol))
    .find((s) => s !== null) ?? null;

/** Daily [day ms, value] pairs, oldest first, positive values only. */
export function emberSeries(rows: { timestamp: number; value: string }[]): [number, number][] {
  const byDay = new Map<number, number>();
  for (const r of rows) {
    const v = emberScaled(r.value, 9);
    if (v !== null && v > 0) byDay.set(r.timestamp, v);
  }
  return [...byDay].toSorted((a, b) => a[0] - b[0]);
}

/**
 * Receipt token and vault address of every listed vault, lowercased, to its symbol. The ATOMIC pool
 * behind a listed vault counts as that vault: "Ember Atomic" holding its own pool is not a holding
 * of another vault.
 */
export function emberTokenIndex(rows: EmberVaultRaw[]): Map<string, string> {
  const out = new Map<string, string>();
  const listed = new Map(rows.filter(emberInScope).map((r) => [r.id, emberSymbol(r)!]));
  for (const raw of rows) {
    const symbol =
      listed.get(raw.id) ??
      (raw.vaultType === 'ATOMIC' ? listed.get(raw.referenceVaultId ?? '') : undefined);
    if (!symbol) continue;
    for (const c of Object.values(raw.detailsByChain))
      for (const a of [c.address, c.receiptCoin?.address]) if (a) out.set(a.toLowerCase(), symbol);
  }
  return out;
}

/** What a capital report says a vault holds, and which of it is shares of other Ember vaults. */
export function readEmberPoc(poc: EmberPoc, own: string, index: Map<string, string>) {
  const protocols = new Map<string, number>();
  const held = new Map<string | null, number>();
  const hold = (a: z.infer<typeof assetRaw>, inEmber: boolean) => {
    const symbol = index.get((a.address ?? '').toLowerCase()) ?? null;
    const usd = emberScaled(a.valueUsdE9, 9) ?? 0;
    if (symbol === own || a.side === 'borrow' || usd <= 0 || (symbol === null && !inEmber)) return;
    held.set(symbol, (held.get(symbol) ?? 0) + usd);
  };
  for (const w of poc.wallets?.wallets ?? []) {
    for (const p of w.protocols ?? []) {
      const name = clean(p.name);
      const usd = emberScaled(p.valueUsdE9, 9) ?? 0;
      if (name && usd > 0) {
        // The same protocol comes as "suilend" from one indexer and "Suilend" from another.
        const key = [...protocols.keys()].find((k) => k.toLowerCase() === name.toLowerCase());
        const label = name[0]!.toUpperCase() + name.slice(1);
        protocols.set(key ?? label, (protocols.get(key ?? label) ?? 0) + usd);
      }
      for (const a of p.assets ?? []) hold(a, name?.toLowerCase() === 'ember');
    }
    for (const t of w.tokens ?? []) hold(t, false);
  }
  return {
    capital: {
      at: toCount(poc.generatedAt)
        ? new Date(toCount(poc.generatedAt)! * 1000).toISOString()
        : null,
      navUsd: emberScaled(poc.systemNavUsdE9, 9),
      protocols: [...protocols]
        .map(([name, usd]) => ({ name, usd }))
        .toSorted((a, b) => b.usd - a.usd),
    },
    heldInEmber: [...held].map(([symbol, usd]) => ({ symbol, usd })),
  };
}

export interface EmberExtras {
  history: [number, number][];
  tvlHistory: [number, number][];
  capital: EmberVault['capital'];
  heldInEmber: EmberVault['heldInEmber'];
}

/** One listed row plus what the per-vault calls returned, to a snapshot vault. */
export function toEmberVault(raw: EmberVaultRaw, x: EmberExtras): EmberVault {
  const chains = Object.entries(raw.detailsByChain)
    .flatMap(([key, c]) => {
      const chainId = EMBER_CHAIN_KEYS[key];
      if (chainId === undefined) return [];
      const evm = chainId !== SUI_CHAIN_ID;
      const d = toCount(c.baseDepositCoin?.decimals);
      const norm = (a: string) => (evm ? a.toLowerCase() : a);
      return [
        {
          chainId,
          address: norm(c.address),
          token: norm(c.receiptCoin?.address ?? c.address),
          status: clean(c.status),
          tvlUsd: emberScaled(c.totalDepositsInUsdE9, 9) ?? 0,
          depositAddress: c.baseDepositCoin?.address ? norm(c.baseDepositCoin.address) : null,
          totalAssets: d === null ? null : emberScaled(c.totalDeposits, d),
          cap: d === null ? null : emberScaled(c.maxDepositsAllowed, d),
        },
      ];
    })
    .toSorted((a, b) => b.tvlUsd - a.tvlUsd);
  const coin = Object.values(raw.detailsByChain)
    .map((c) => clean(c.baseDepositCoin?.symbol))
    .find((s) => s !== null);
  const rate = emberScaled(raw.rateE18, 18);
  const configs = Object.values(raw.detailsByChain).flatMap((c) => c.instantWithdrawConfig ?? []);
  const target = emberScaled(raw.reportedApy?.targetApyE9, 9);
  return {
    id: raw.id,
    symbol: emberSymbol(raw)!,
    name: raw.name.trim(),
    strategy: clean(raw.strategy),
    category: clean(raw.category),
    description: clean(raw.description),
    managers: (raw.managers ?? [])
      .toSorted((a, b) => (toCount(a.rank) ?? 99) - (toCount(b.rank) ?? 99))
      .map((m) => clean(m.name))
      .filter((m): m is string => m !== null),
    isPrivate: raw.isPrivate === true || hasTag(raw, /^private$/i),
    kycRequired: hasTag(raw, /^kyc[ _]required$/i),
    deprecated: hasTag(raw, /^deprecated$/i),
    withdrawalsDisabled: hasTag(raw, /^withdrawal disabled$/i),
    withdrawalAllowlist:
      raw.isWithdrawalRestricted === true ||
      Object.values(raw.detailsByChain).some((c) => c.isWithdrawalRestricted === true),
    createdAt: toCount(raw.createdAt) ? new Date(toCount(raw.createdAt)!).toISOString() : null,
    depositors: toCount(raw.activeDepositorsCount),
    deposit: { symbol: coin ? (COIN_NAME[coin] ?? coin) : '' },
    chains,
    tvlUsd: emberTvl(raw),
    sharePrice: rate !== null && rate > 0 ? 1 / rate : null,
    performanceFee: emberScaled(raw.weeklyPerformanceFeeBpsE9, 9),
    managementFee: emberScaled(raw.managementFeePercentE18, 18),
    redemptionFee: emberScaled(raw.redemptionFeePercentageE18, 18),
    // 0 means "see the text" wherever a text is given.
    withdrawalDays: toCount(raw.withdrawalPeriodDays) || null,
    withdrawalText: clean(raw.withdrawalPeriod),
    priceUpdates: clean(raw.priceUpdatesFrequencyRemarks),
    targetApy: target !== null && target > 0 ? target : null,
    instant: configs.length
      ? {
          fee: Math.max(
            ...configs.map(
              (c) => emberScaled(c.effectiveFeePercentageE18 ?? c.feePercentageE18, 18) ?? 0,
            ),
          ),
          holdback: Math.max(...configs.map((c) => emberScaled(c.holdbackPercentageE18, 18) ?? 0)),
          availableUsd: configs.some((c) => c.availableCapacityInUsdE9)
            ? configs.reduce((s, c) => s + (emberScaled(c.availableCapacityInUsdE9, 9) ?? 0), 0)
            : null,
        }
      : null,
    capital: x.capital,
    heldInEmber: x.heldInEmber,
    history: x.history,
    tvlHistory: x.tvlHistory,
  };
}

/** The day the price last changed, ms; null when it never did in the stored history. */
export function emberLastMove(history: readonly (readonly [number, number])[]): number | null {
  for (let i = history.length - 1; i > 0; i--)
    if (history[i]![1] !== history[i - 1]![1]) return history[i]![0];
  return null;
}

/** True when the price changed within `days` before the newest point. */
export function emberPriceMoved(
  history: readonly (readonly [number, number])[],
  days: number,
): boolean {
  const last = emberLastMove(history);
  const end = history.at(-1)?.[0];
  return last !== null && end !== undefined && last > end - days * 86_400_000;
}
