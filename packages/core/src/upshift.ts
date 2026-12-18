import { z } from 'zod';
import { SOLANA_CHAIN_ID } from './kamino';
import { upshiftOnchainRunSchema, upshiftOnchainSchema } from './upshift-onchain';

/**
 * Upshift (upshift.finance): a vault platform where each vault is run by an independent strategist
 * (curator). Written by the indexer pipeline `upshift-vaults` into api_snapshots (source
 * UPSHIFT_VAULTS_SOURCE), read by the web universe.
 *
 * Source: Upshift's public REST API, no key (docs.upshift.finance/rest-api, checked 2026-12-07).
 * One list request carries everything we show; the single-vault route returns the same row, so the
 * pipeline makes no per-vault calls. `load_snapshots=false` drops the deprecated per-vault snapshot
 * array (the list goes from 14.5 MB to about 0.6 MB and the deprecation headers stop).
 *
 * What the API states, and what it leaves open (each is repeated where it matters):
 * - TVL: `tvl` and `latest_reported_tvl` are equal on every row. The SDK docs call it USD and sum
 *   `latest_reported_tvl` for the total; the as-of time is `freshness.apy_computed_at`, "when
 *   historical_apy / TVL / drawdown were last recomputed".
 * - APY: `historical_apy` and `historical_compound_apy` hold the realised APY over 1, 7 and 30 days
 *   (decimal fractions); `default_apy_horizon` is the window Upshift's app shows. `reported_apy.apy`
 *   is a figure the vault's operator entered, often stale and null on most vaults: a cross-check,
 *   never the net APY. Whether either is net of fees is not stated.
 * - `campaign_apy` is a percent, not a ratio: on vaults flagged `is_campaign_apy_target_top_up` the
 *   30-day (or 7-day) APY plus campaign_apy / 100 equals the vault's target APY exactly. The docs
 *   call every rate a decimal fraction, so the unit is only trusted on top-up vaults.
 * - Fee fields (`weekly_performance_fee_bps`, `platform_fee_override.management_fee`) have no stated
 *   unit or period. They are kept raw in the snapshot and not shown.
 * - `instant_redeem_config` describes the swap path for RWA holders (RWA Clear), not a depositor
 *   exit, and `withdrawal_margin_seconds` is a display buffer on top of an on-chain lag the API
 *   does not give. Neither says how fast a depositor gets out, so exit terms stay unknown.
 * - Chain ids: positive ids are EVM; -1 Solana, -2 Sui and -3 Stellar (checked against `chain_type`
 *   and the per-chain metadata object on every row).
 */

export const UPSHIFT_VAULTS_SOURCE = 'upshift:vaults';
export const UPSHIFT_API = 'https://api.upshift.finance/v1';
/** Drops the deprecated snapshot array: the list is about 0.6 MB instead of 14.5 MB. */
export const upshiftListUrl = `${UPSHIFT_API}/tokenized_vaults?load_snapshots=false`;
export const upshiftVaultUrl = (address: string) => `${UPSHIFT_API}/tokenized_vaults/${address}`;
export const upshiftVaultSlug = (chainId: number, address: string) =>
  `upshift-${chainId}-${address.toLowerCase()}`;

/**
 * Pseudo chain ids for the non-EVM chains, SLIP-44 coin types like SOLANA_CHAIN_ID (501): Stellar
 * 148, Sui 784. None of the chains we index uses them, and no Upshift EVM vault sits on them.
 */
export const STELLAR_CHAIN_ID = 148;
export const SUI_CHAIN_ID = 784;

/** Upshift's id for a non-EVM chain to ours. */
const NON_EVM: Record<number, { id: number; kind: 'solana' | 'sui' | 'stellar' }> = {
  [-1]: { id: SOLANA_CHAIN_ID, kind: 'solana' },
  [-2]: { id: SUI_CHAIN_ID, kind: 'sui' },
  [-3]: { id: STELLAR_CHAIN_ID, kind: 'stellar' },
};

/**
 * EVM mainnets Upshift has vaults on, by chain id, with the name each chain gives itself. An
 * explicit list because public chain lists disagree (chainid.network calls 999 the Wanchain
 * testnet; it is HyperEVM, which Upshift's Doma HYPE and Hyperbeat vaults sit on). Any other id,
 * Sepolia included, is not mainnet as far as we know and lands in `otherChains`.
 */
export const UPSHIFT_EVM_CHAINS: Record<number, string> = {
  1: 'Ethereum',
  56: 'BNB Chain',
  14: 'Flare',
  143: 'Monad',
  196: 'X Layer',
  999: 'HyperEVM',
  4114: 'Citrea',
  4153: 'RISE',
  4217: 'Tempo',
  8453: 'Base',
  9745: 'Plasma',
  25363: 'Fluent',
  31612: 'Mezo',
  43114: 'Avalanche',
  57073: 'Ink',
};

// --- raw API -------------------------------------------------------------------------------

const num = z.number().nullish();
const horizons = z.record(z.string(), z.number()).nullish();

export const upshiftRawSchema = z.looseObject({
  address: z.string(),
  chain: z.number().nullish(),
  chain_type: z.string().nullish(),
  status: z.string().nullish(),
  is_visible: z.boolean().nullish(),
  withdrawal_only: z.boolean().nullish(),
  vault_name: z.string().nullish(),
  receipt_token_symbol: z.string().nullish(),
  description: z.string().nullish(),
  public_type: z.string().nullish(),
  internal_type: z.string().nullish(),
  vault_logo_url: z.string().nullish(),
  start_datetime: z.string().nullish(),
  tvl: num,
  latest_reported_tvl: num,
  historical_apy: horizons,
  historical_compound_apy: horizons,
  default_apy_horizon: z.number().nullish(),
  campaign_apy: num,
  requires_kyc: z.boolean().nullish(),
  withdrawal_margin_seconds: num,
  weekly_performance_fee_bps: num,
  platform_fee_override: z
    .looseObject({ management_fee: num, is_fee_waived: z.boolean().nullish() })
    .nullish(),
  underlying_vault_address: z.string().nullish(),
  apy_override: z.looseObject({ is_campaign_apy_target_top_up: z.boolean().nullish() }).nullish(),
  reported_apy: z
    .looseObject({ apy: num, updated_at: z.string().nullish(), explainer: z.string().nullish() })
    .nullish(),
  freshness: z.looseObject({ apy_computed_at: z.string().nullish() }).nullish(),
  hardcoded_strategists: z
    .array(z.looseObject({ strategist_name: z.string().nullish() }))
    .nullish(),
  rewards: z
    .array(
      z.looseObject({
        text: z.string().nullish(),
        multiplier: num,
        start_datetime: z.string().nullish(),
        end_datetime: z.string().nullish(),
      }),
    )
    .nullish(),
  instant_redeem_config: z
    .looseObject({
      output_asset_symbol: z.string().nullish(),
      is_paused: z.boolean().nullish(),
      redeemable_assets: z.array(z.looseObject({ symbol: z.string().nullish() })).nullish(),
    })
    .nullish(),
  solana_vault_metadata: z.looseObject({ deposit_token_symbol: z.string().nullish() }).nullish(),
  stellar_vault_metadata: z
    .looseObject({
      deposit_token_symbol: z.string().nullish(),
      network_name: z.string().nullish(),
    })
    .nullish(),
  sui_vault_metadata: z
    .looseObject({
      deposit_token_symbol: z.string().nullish(),
      network_name: z.string().nullish(),
    })
    .nullish(),
});
export type UpshiftRaw = z.infer<typeof upshiftRawSchema>;
export const upshiftListSchema = z.array(z.unknown());

// --- snapshot ------------------------------------------------------------------------------

const windows = z.object({
  d1: z.number().nullable(),
  d7: z.number().nullable(),
  d30: z.number().nullable(),
});

export const upshiftVaultSchema = z.object({
  /** Our chain id: the EVM id, or a pseudo id for Solana (501), Sui (784) and Stellar (148). */
  chainId: z.number(),
  kind: z.enum(['evm', 'solana', 'sui', 'stellar']),
  /** EVM addresses lowercased; Solana, Sui and Stellar ids are case-sensitive and kept as is. */
  address: z.string(),
  name: z.string(),
  receiptSymbol: z.string().nullable(),
  description: z.string().nullable(),
  /** Upshift's own type label: "DeFi Yield", "Lending", "Pre-deposit". */
  publicType: z.string().nullable(),
  /** Only an https URL Upshift states; null when it states none. */
  logoUrl: z.string().nullable(),
  /** Strategist names in `hardcoded_strategists`. The only place the API names who runs a vault. */
  strategists: z.array(z.string()),
  /** Deposit token symbol, stated by the Solana, Sui and Stellar metadata only. */
  depositSymbol: z.string().nullable(),
  tvlUsd: z.number().nullable(),
  /** freshness.apy_computed_at: when Upshift last recomputed TVL and APY. ISO, null when absent. */
  asOf: z.string().nullable(),
  /** Calendar date (UTC assumed; the API gives no zone) of start_datetime. */
  startDate: z.string().nullable(),
  /** Realised APY over 1, 7 and 30 days, ratios, as Upshift states them. */
  apySimple: windows,
  apyCompound: windows,
  /** default_apy_horizon: the window Upshift's app shows. Null when it states none. */
  defaultHorizonDays: z.number().nullable(),
  /** Net APY we use: see upshiftNetApy. Null when no honest figure exists. */
  netApy: z.number().nullable(),
  netApyWindowDays: z.number().nullable(),
  netApyBasis: z.enum(['compound', 'simple']).nullable(),
  /** False when Upshift states no default window and we fell back to 30 days. */
  netApyWindowStated: z.boolean(),
  /** reported_apy.apy: the operator-entered figure, a cross-check. Ratio. */
  reportedApy: z.object({ apy: z.number(), updatedAt: z.string().nullable() }).nullable(),
  /** campaign_apy as a ratio, only on top-up vaults (see the file header); null otherwise. */
  campaignTopUpApy: z.number().nullable(),
  rewards: z.array(
    z.object({
      name: z.string(),
      multiplier: z.number().nullable(),
      startAt: z.string().nullable(),
      endAt: z.string().nullable(),
    }),
  ),
  requiresKyc: z.boolean().nullable(),
  withdrawalMarginSec: z.number().nullable(),
  instantRedeem: z
    .object({
      outputAsset: z.string().nullable(),
      paused: z.boolean().nullable(),
      redeemableAssets: z.array(z.string()),
    })
    .nullable(),
  /** Raw fee fields, unit and period not stated by Upshift: kept for the record, not shown. */
  feesRaw: z.object({
    weeklyPerformanceFeeBps: z.number().nullable(),
    managementFee: z.number().nullable(),
    waived: z.boolean().nullable(),
  }),
  detailUrl: z.string(),
  /**
   * Contract reads of an EVM vault on a chain we have an RPC for (see upshift-onchain.ts). Absent
   * on Solana, Sui and Stellar vaults and on chains we do not read; the API figures above stay as
   * Upshift states them, for comparison.
   */
  onchain: upshiftOnchainSchema.nullable().optional(),
});
export type UpshiftVault = z.infer<typeof upshiftVaultSchema>;

/** Why a listed vault is not in the snapshot's vault list. */
export const UPSHIFT_LEFT_OUT = [
  'hidden',
  'not-active',
  'withdrawal-only',
  'wrapper',
  'testnet',
  'other-chain',
] as const;
export type UpshiftLeftOut = (typeof UPSHIFT_LEFT_OUT)[number];

const leftOutEntry = z.object({ vaults: z.number(), tvlUsd: z.number() });

export const upshiftSnapshotSchema = z.object({
  fetchedAt: z.string(),
  /** Vaults the list returned, every status. */
  listed: z.number(),
  floorUsd: z.number(),
  vaults: z.array(upshiftVaultSchema),
  /** Counts and TVL of what the filters dropped. `other-chain` is detailed in otherChains. */
  leftOut: z.object({
    hidden: leftOutEntry,
    'not-active': leftOutEntry,
    'withdrawal-only': leftOutEntry,
    wrapper: leftOutEntry,
    testnet: leftOutEntry,
    'other-chain': leftOutEntry,
  }),
  /** Visible, active vaults on a chain we have no name for: per chain, count and TVL. */
  otherChains: z.array(z.object({ chainId: z.number(), vaults: z.number(), tvlUsd: z.number() })),
  /** The run's contract reads: blocks, history days still to read, errors. */
  onchain: upshiftOnchainRunSchema.optional(),
});
export type UpshiftSnapshot = z.infer<typeof upshiftSnapshotSchema>;

// --- pure helpers --------------------------------------------------------------------------

const finite = (v: number | null | undefined): number | null =>
  v === null || v === undefined || !Number.isFinite(v) ? null : v;

const toWindows = (h: Record<string, number> | null | undefined) => ({
  d1: finite(h?.['1']),
  d7: finite(h?.['7']),
  d30: finite(h?.['30']),
});

const WINDOW_KEY = { 1: 'd1', 7: 'd7', 30: 'd30' } as const;

/** Statuses Upshift's docs describe as taking deposits: `active`. `closed` and `migrated` do not. */
export const UPSHIFT_OPEN_STATUS = 'active';

/** Mainnet chain of a row, or why it is not one. `other` carries Upshift's raw id. */
export function upshiftChainOf(
  v: Pick<
    UpshiftRaw,
    'chain' | 'stellar_vault_metadata' | 'sui_vault_metadata' | 'solana_vault_metadata'
  >,
):
  | { ok: true; chainId: number; kind: UpshiftVault['kind'] }
  | { ok: false; reason: 'testnet' | 'other-chain'; apiChainId: number } {
  const id = v.chain ?? 0;
  const non = NON_EVM[id];
  if (non) {
    // Stellar and Sui metadata name the network; a testnet vault is dropped, not relabelled.
    const net = (non.kind === 'stellar' ? v.stellar_vault_metadata : v.sui_vault_metadata)
      ?.network_name;
    if (non.kind !== 'solana' && net !== 'mainnet')
      return { ok: false, reason: 'testnet', apiChainId: id };
    return { ok: true, chainId: non.id, kind: non.kind };
  }
  if (id in UPSHIFT_EVM_CHAINS) return { ok: true, chainId: id, kind: 'evm' };
  // Sepolia is the only testnet id the API has shown; other unknown ids are named, not guessed.
  if (id === 11155111) return { ok: false, reason: 'testnet', apiChainId: id };
  return { ok: false, reason: 'other-chain', apiChainId: id };
}

/**
 * The net APY of a row: the realised APY over Upshift's default window, compounded when Upshift
 * gives the compounded twin, simple otherwise. Rules, each so that a missing figure is never shown
 * as 0%:
 * - No window stated: use the 30-day figure and say so (`windowStated` false).
 * - All three windows exactly 0: Upshift has measured nothing (K3 Neutrl, Hyperbeat), so null.
 * - Vault younger than the window: the figure covers less than the window, so null.
 */
export function upshiftNetApy(
  raw: Pick<UpshiftRaw, 'historical_apy' | 'historical_compound_apy' | 'default_apy_horizon'> & {
    start_datetime?: string | null;
  },
  nowMs: number,
): {
  apy: number | null;
  windowDays: number | null;
  basis: 'compound' | 'simple' | null;
  windowStated: boolean;
} {
  const stated = raw.default_apy_horizon;
  const horizon = stated === 1 || stated === 7 || stated === 30 ? stated : 30;
  const none = { apy: null, windowDays: horizon, basis: null, windowStated: stated === horizon };
  const simple = toWindows(raw.historical_apy);
  if (simple.d1 === 0 && simple.d7 === 0 && simple.d30 === 0) return none;
  const start = raw.start_datetime ? Date.parse(`${raw.start_datetime.replace(/Z$/, '')}Z`) : NaN;
  if (Number.isFinite(start) && nowMs - start < horizon * 86_400_000) return none;
  const key = WINDOW_KEY[horizon];
  const compound = toWindows(raw.historical_compound_apy)[key];
  if (compound !== null) return { ...none, apy: compound, basis: 'compound' };
  const s = simple[key];
  return s === null ? none : { ...none, apy: s, basis: 'simple' };
}

const clean = (s: string | null | undefined) => s?.trim() || null;
const iso = (s: string | null | undefined) =>
  s ? new Date(/Z|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`).toISOString() : null;
const httpsUrl = (s: string | null | undefined) => {
  const t = s?.trim();
  return t?.startsWith('https://') ? t : null;
};

/** One in-scope row to a snapshot vault. Call upshiftChainOf first; it gives chainId and kind. */
export function toUpshiftVault(
  raw: UpshiftRaw,
  chain: { chainId: number; kind: UpshiftVault['kind'] },
  nowMs: number = Date.now(),
): UpshiftVault {
  const net = upshiftNetApy(raw, nowMs);
  const reported = finite(raw.reported_apy?.apy);
  const topUp = raw.apy_override?.is_campaign_apy_target_top_up === true;
  const campaign = finite(raw.campaign_apy);
  const address = chain.kind === 'evm' ? raw.address.toLowerCase() : raw.address;
  const start = raw.start_datetime ? iso(raw.start_datetime) : null;
  return {
    chainId: chain.chainId,
    kind: chain.kind,
    address,
    name: clean(raw.vault_name) ?? raw.receipt_token_symbol ?? address,
    receiptSymbol: clean(raw.receipt_token_symbol),
    description: clean(raw.description),
    publicType: clean(raw.public_type),
    logoUrl: httpsUrl(raw.vault_logo_url),
    strategists: [
      ...new Set(
        (raw.hardcoded_strategists ?? [])
          .map((s) => clean(s.strategist_name))
          .filter((s): s is string => s !== null),
      ),
    ],
    depositSymbol: clean(
      (raw.solana_vault_metadata ?? raw.stellar_vault_metadata ?? raw.sui_vault_metadata)
        ?.deposit_token_symbol,
    ),
    tvlUsd: finite(raw.tvl) ?? finite(raw.latest_reported_tvl),
    asOf: iso(raw.freshness?.apy_computed_at),
    startDate: start ? start.slice(0, 10) : null,
    apySimple: toWindows(raw.historical_apy),
    apyCompound: toWindows(raw.historical_compound_apy),
    defaultHorizonDays: finite(raw.default_apy_horizon),
    netApy: net.apy,
    netApyWindowDays: net.apy === null ? null : net.windowDays,
    netApyBasis: net.basis,
    netApyWindowStated: net.windowStated,
    reportedApy:
      reported === null ? null : { apy: reported, updatedAt: iso(raw.reported_apy?.updated_at) },
    campaignTopUpApy: topUp && campaign !== null ? campaign / 100 : null,
    rewards: (raw.rewards ?? [])
      .filter((r) => clean(r.text) !== null)
      .map((r) => ({
        name: clean(r.text)!,
        multiplier: finite(r.multiplier),
        startAt: iso(r.start_datetime),
        endAt: iso(r.end_datetime),
      })),
    requiresKyc: raw.requires_kyc ?? null,
    withdrawalMarginSec: finite(raw.withdrawal_margin_seconds),
    instantRedeem: raw.instant_redeem_config
      ? {
          outputAsset: clean(raw.instant_redeem_config.output_asset_symbol),
          paused: raw.instant_redeem_config.is_paused ?? null,
          redeemableAssets: (raw.instant_redeem_config.redeemable_assets ?? [])
            .map((a) => clean(a.symbol))
            .filter((s): s is string => s !== null),
        }
      : null,
    feesRaw: {
      weeklyPerformanceFeeBps: finite(raw.weekly_performance_fee_bps),
      managementFee: finite(raw.platform_fee_override?.management_fee),
      waived: raw.platform_fee_override?.is_fee_waived ?? null,
    },
    detailUrl: upshiftVaultUrl(raw.address),
  };
}

/**
 * The scope filters, in order. A row that fails one is counted under that reason, not listed:
 * not visible, status other than active (closed and migrated take no deposits), withdrawal-only
 * (the docs do not say these should be shown), a wrapper over another vault (its deposits sit in
 * that vault and are already counted there), a testnet, or a chain we have no name for.
 */
export function classifyUpshift(
  raw: UpshiftRaw,
):
  | { in: true; chain: { chainId: number; kind: UpshiftVault['kind'] } }
  | { in: false; reason: UpshiftLeftOut; apiChainId: number } {
  const apiChainId = raw.chain ?? 0;
  const chain = upshiftChainOf(raw);
  // Testnets first: a hidden Sepolia test vault is a testnet, not a "hidden" vault.
  if (!chain.ok && chain.reason === 'testnet') return { in: false, reason: 'testnet', apiChainId };
  if (raw.is_visible !== true) return { in: false, reason: 'hidden', apiChainId };
  if (raw.status !== UPSHIFT_OPEN_STATUS) return { in: false, reason: 'not-active', apiChainId };
  if (raw.withdrawal_only === true) return { in: false, reason: 'withdrawal-only', apiChainId };
  if (raw.underlying_vault_address) return { in: false, reason: 'wrapper', apiChainId };
  if (!chain.ok) return { in: false, reason: 'other-chain', apiChainId };
  return { in: true, chain: { chainId: chain.chainId, kind: chain.kind } };
}

/** Raw list to snapshot. Rows that do not parse are skipped and passed to `warn`. */
export function buildUpshiftSnapshot(
  list: unknown[],
  floorUsd: number,
  warn: (m: string) => void,
  now: Date = new Date(),
): UpshiftSnapshot {
  const zero = () => ({ vaults: 0, tvlUsd: 0 });
  const leftOut: UpshiftSnapshot['leftOut'] = {
    hidden: zero(),
    'not-active': zero(),
    'withdrawal-only': zero(),
    wrapper: zero(),
    testnet: zero(),
    'other-chain': zero(),
  };
  const other = new Map<number, { vaults: number; tvlUsd: number }>();
  const vaults: UpshiftVault[] = [];
  for (const r of list) {
    const parsed = upshiftRawSchema.safeParse(r);
    if (!parsed.success) {
      warn(`upshift: row skipped, schema drift: ${JSON.stringify(r).slice(0, 120)}`);
      continue;
    }
    const raw = parsed.data;
    const c = classifyUpshift(raw);
    const tvl = finite(raw.tvl) ?? finite(raw.latest_reported_tvl) ?? 0;
    if (!c.in) {
      leftOut[c.reason].vaults += 1;
      leftOut[c.reason].tvlUsd += tvl;
      if (c.reason === 'other-chain') {
        const o = other.get(c.apiChainId) ?? zero();
        o.vaults += 1;
        o.tvlUsd += tvl;
        other.set(c.apiChainId, o);
      }
      continue;
    }
    vaults.push(toUpshiftVault(raw, c.chain, now.getTime()));
  }
  return {
    fetchedAt: now.toISOString(),
    listed: list.length,
    floorUsd,
    vaults: vaults.toSorted((a, b) => (b.tvlUsd ?? 0) - (a.tvlUsd ?? 0)),
    leftOut,
    otherChains: [...other.entries()]
      .map(([chainId, o]) => ({ chainId, ...o }))
      .toSorted((a, b) => b.tvlUsd - a.tvlUsd),
  };
}
