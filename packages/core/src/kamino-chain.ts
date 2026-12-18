import { base58 } from './jupiter-lend';

/**
 * Kamino Earn vaults read from the Solana chain: the decoders and the arithmetic, pure (no RPC). The
 * indexer pipeline `kamino-vaults` fetches the accounts and passes their bytes here.
 *
 * Programs (both ids from the klend-sdk codegen at KLEND_SDK_COMMIT, src/@codegen/{kvault,klend}/programId.ts):
 * - kvault KVAULT_PROGRAM owns one `VaultState` account per Earn vault.
 * - klend KLEND_PROGRAM owns the `Reserve` accounts a vault lends into and their `LendingMarket`s.
 *
 * Layouts: the Anchor IDLs src/idl/kvault.json and src/idl/klend.json in
 * github.com/Kamino-Finance/klend-sdk at KLEND_SDK_COMMIT (borsh, no padding; offsets below include
 * the 8-byte account discriminator, sha256("account:<Name>")[0..8]).
 *
 * Arithmetic, as the SDK's KaminoVaultClient.computeVaultHoldings and KaminoReserve do it:
 * - A reserve's total supply = available + borrowed − protocol fees − referrer fees − pending
 *   referrer fees (all "Sf" fields are fixed point with 60 fractional bits). Interest since the
 *   reserve's last refresh is added the way klend's `compound_interest` does (curve rate at the
 *   stored utilization, host fixed rate, three-term compounding, protocol take). The reserve's
 *   rewards drip (`distribute_rewards`) is not simulated: it needs the market's reward cap, and it
 *   is zero on every reserve a listed vault used when this was written.
 * - One cToken redeems for totalSupply / cToken supply of liquidity.
 * - Vault AUM = tokenAvailable + Σ cTokens held × that rate; net AUM = AUM − pendingFees.
 * - Tokens per share = net AUM / sharesIssued. sharesIssued is the program's count, which is the
 *   share mint's supply plus shares the program keeps unminted (1,000 base units on every vault
 *   read): the SDK and the program price shares with sharesIssued, so we do too.
 */

export const KVAULT_PROGRAM = 'KvauGMspG5k6rtzrqqn7WNn3oZdyKqLKwK2XWQ8FLjd';
export const KLEND_PROGRAM = 'KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD';
export const KLEND_SDK_COMMIT = '6a26d6f1b5afb29953ffd139ee8c0c4ca5f26ce6';
export const KVAULT_IDL_URL = `https://github.com/Kamino-Finance/klend-sdk/blob/${KLEND_SDK_COMMIT}/src/idl/kvault.json`;
export const KLEND_IDL_URL = `https://github.com/Kamino-Finance/klend-sdk/blob/${KLEND_SDK_COMMIT}/src/idl/klend.json`;

export const VAULT_STATE_SIZE = 62_552;
export const VAULT_STATE_DISCRIMINATOR = [228, 196, 82, 165, 98, 210, 235, 152] as const;
export const RESERVE_SIZE = 8_624;
export const RESERVE_DISCRIMINATOR = [43, 242, 204, 202, 26, 247, 59, 127] as const;
/** LendingMarket.name: 32 bytes at this offset (read with a dataSlice). */
export const LENDING_MARKET_NAME_OFFSET = 3_248;
export const LENDING_MARKET_NAME_LENGTH = 32;

const ALLOCATIONS = 25;
const ALLOCATION_SIZE = 2_160;
const ALLOCATIONS_AT = 312;
const DEFAULT_PUBKEY = '11111111111111111111111111111111';
const U64_MAX = 2n ** 64n - 1n;
const SF = 2 ** 60;
/** klend accrual units per year: slots for a Legacy reserve (2 a second), seconds for TrueApr. */
const SLOTS_PER_YEAR = 2 * 86_400 * 365;
const SECONDS_PER_YEAR = 86_400 * 365;

const view = (d: Uint8Array) => new DataView(d.buffer, d.byteOffset, d.byteLength);
const u64 = (d: Uint8Array, o: number) => view(d).getBigUint64(o, true);
const u128 = (d: Uint8Array, o: number) => u64(d, o) + (u64(d, o + 8) << 64n);
const key = (d: Uint8Array, o: number) => base58(d.subarray(o, o + 32));
const text = (d: Uint8Array, o: number, n: number) =>
  new TextDecoder()
    .decode(d.subarray(o, o + n))
    .replace(/\0+$/, '')
    .trim();
const sameBytes = (d: Uint8Array, want: readonly number[]) => want.every((b, i) => d[i] === b);

export interface KvaultAllocation {
  reserve: string;
  /** Target weight the allocation admin set (relative to the other weights). */
  weight: bigint;
  /** Most the vault may hold in this reserve, in base units of the deposit token; u64::MAX = none. */
  tokenCap: bigint;
  /** cTokens of the reserve the vault holds. */
  ctokens: bigint;
}

export interface KvaultState {
  address: string;
  admin: string;
  tokenMint: string;
  tokenDecimals: number;
  sharesMint: string;
  sharesDecimals: number;
  /** Deposit tokens held by the vault, not lent (base units). */
  tokenAvailable: bigint;
  sharesIssued: bigint;
  unallocatedWeight: bigint;
  performanceFeeBps: number;
  managementFeeBps: number;
  lastFeeChargeTs: number;
  pendingFeesSf: bigint;
  allocations: KvaultAllocation[];
  /** Interest the vault has earned since launch, as of its last fee charge (Sf, base units). */
  cumulativeEarnedInterestSf: bigint;
  name: string;
  farm: string | null;
  creationTs: number;
  unallocatedTokensCap: bigint;
  allocationAdmin: string | null;
  /** Most the vault accepts in all, base units; 0 = no cap. */
  depositCap: bigint;
}

/** One `VaultState` account; null when the size or discriminator does not match. */
export function decodeKvault(address: string, data: Uint8Array): KvaultState | null {
  if (data.length !== VAULT_STATE_SIZE || !sameBytes(data, VAULT_STATE_DISCRIMINATOR)) return null;
  const allocations: KvaultAllocation[] = [];
  for (let i = 0; i < ALLOCATIONS; i++) {
    const o = ALLOCATIONS_AT + i * ALLOCATION_SIZE;
    const reserve = key(data, o);
    if (reserve === DEFAULT_PUBKEY) continue;
    allocations.push({
      reserve,
      weight: u64(data, o + 64),
      tokenCap: u64(data, o + 72),
      ctokens: u64(data, o + 1104),
    });
  }
  const farm = key(data, 58_600);
  const allocationAdmin = key(data, 58_648);
  return {
    address,
    admin: key(data, 8),
    tokenMint: key(data, 80),
    tokenDecimals: Number(u64(data, 112)),
    sharesMint: key(data, 184),
    sharesDecimals: Number(u64(data, 216)),
    tokenAvailable: u64(data, 224),
    sharesIssued: u64(data, 232),
    unallocatedWeight: u64(data, 248),
    performanceFeeBps: Number(u64(data, 256)),
    managementFeeBps: Number(u64(data, 264)),
    lastFeeChargeTs: Number(u64(data, 272)),
    pendingFeesSf: u128(data, 296),
    allocations,
    cumulativeEarnedInterestSf: u128(data, 58_480),
    name: text(data, 58_528, 40),
    farm: farm === DEFAULT_PUBKEY ? null : farm,
    creationTs: Number(u64(data, 58_632)),
    unallocatedTokensCap: u64(data, 58_640),
    allocationAdmin: allocationAdmin === DEFAULT_PUBKEY ? null : allocationAdmin,
    depositCap: u64(data, 58_736),
  };
}

export interface KlendReserve {
  address: string;
  lendingMarket: string;
  mint: string;
  decimals: number;
  lastUpdateSlot: number;
  /** Unix seconds of the last refresh; 0 on accounts last written before the field existed. */
  lastUpdateTs: number;
  /** 0 Legacy (accrues per slot), 1 TrueApr (accrues per second). */
  interestRateBasis: number;
  available: bigint;
  borrowedSf: bigint;
  protocolFeesSf: bigint;
  referrerFeesSf: bigint;
  pendingReferrerFeesSf: bigint;
  /** Oracle price the reserve stored at its last price refresh, USD per token. */
  marketPrice: number;
  marketPriceTs: number;
  ctokenSupply: bigint;
  loanToValuePct: number;
  protocolTakeRatePct: number;
  hostFixedInterestRateBps: number;
  /** Borrow-rate curve, [utilization, rate] as ratios, up to the 100% point. */
  curve: [number, number][];
  /** Token name in the reserve config (the symbol the market shows). */
  symbol: string;
  /** Reserve rewards drip: budget left and amount per accrual unit (base units). */
  rewardsAvailable: bigint;
  rewardsPerUnit: bigint;
}

/** One klend `Reserve` account; null when the size or discriminator does not match. */
export function decodeKlendReserve(address: string, data: Uint8Array): KlendReserve | null {
  if (data.length !== RESERVE_SIZE || !sameBytes(data, RESERVE_DISCRIMINATOR)) return null;
  const v = view(data);
  const curve: [number, number][] = [];
  for (let i = 0; i < 11; i++) {
    const util = v.getUint32(4_920 + i * 8, true);
    curve.push([util / 10_000, v.getUint32(4_924 + i * 8, true) / 10_000]);
    if (util === 10_000) break;
  }
  return {
    address,
    lendingMarket: key(data, 32),
    mint: key(data, 128),
    decimals: Number(u64(data, 272)),
    lastUpdateSlot: Number(u64(data, 16)),
    lastUpdateTs: v.getUint32(28, true),
    interestRateBasis: data[4_865]!,
    available: u64(data, 224),
    borrowedSf: u128(data, 232),
    protocolFeesSf: u128(data, 344),
    referrerFeesSf: u128(data, 360),
    pendingReferrerFeesSf: u128(data, 376),
    marketPrice: Number(u128(data, 248)) / SF,
    marketPriceTs: Number(u64(data, 264)),
    ctokenSupply: u64(data, 2_592),
    loanToValuePct: data[4_872]!,
    protocolTakeRatePct: data[4_870]!,
    hostFixedInterestRateBps: v.getUint16(4_858, true),
    curve,
    symbol: text(data, 5_032, 32),
    rewardsAvailable: u64(data, 440),
    rewardsPerUnit: u64(data, 5_792),
  };
}

/** True when the reserve drips rewards into its supply (not simulated between refreshes). */
export const reserveDrips = (r: KlendReserve) => r.rewardsAvailable > 0n && r.rewardsPerUnit > 0n;

/** The 32-byte name field of a `LendingMarket` (read with a dataSlice); null when blank. */
export const decodeMarketName = (slice: Uint8Array): string | null =>
  text(slice, 0, LENDING_MARKET_NAME_LENGTH) || null;

/** Borrow rate on the curve at this utilization (linear between points), as klend's getBorrowRate. */
export function curveRate(curve: [number, number][], utilization: number): number | null {
  if (curve.length < 2) return null;
  const u = Math.min(Math.max(utilization, 0), 1);
  for (let i = 1; i < curve.length; i++) {
    const [x1, y1] = curve[i]!;
    const [x0, y0] = curve[i - 1]!;
    if (u === x1) return y1;
    if (u <= x1) return x1 > x0 ? y0 + ((u - x0) * (y1 - y0)) / (x1 - x0) : null;
  }
  return null;
}

/** klend's approximate_compounded_interest: (1 + r/n)^t to three terms. */
function compounded(rate: number, units: number, perYear: number): number {
  if (units <= 0) return 1;
  const b = rate / perYear;
  if (units <= 4) return (1 + b) ** units;
  const t1 = b * units;
  const t2 = (t1 * b * (units - 1)) / 2;
  const t3 = (t2 * b * (units - 2)) / 3;
  return 1 + t1 + t2 + t3;
}

/** APR compounded per slot to an APY, as the SDK's calculateAPYFromAPR. */
const apy = (apr: number) => (1 + apr / SLOTS_PER_YEAR) ** SLOTS_PER_YEAR - 1;

/** Utilization and total supply at the last refresh, in base units (floats). */
function lastRefresh(r: KlendReserve) {
  const borrowed = Number(r.borrowedSf) / SF;
  const fees = Number(r.protocolFeesSf + r.referrerFeesSf + r.pendingReferrerFeesSf) / SF;
  const supply = Number(r.available) + borrowed - fees;
  return { borrowed, fees, supply, utilization: supply > 0 ? borrowed / supply : 0 };
}

export interface ReadAt {
  slot: number;
  /** Unix seconds of that slot. */
  unix: number;
}

/**
 * Total liquidity supply in base units as a refresh at `at` would leave it: interest since the last
 * refresh added (curve rate at the stored utilization plus the host fixed rate), the protocol's
 * take of it subtracted (referral rate 0, as the SDK's estimate).
 */
export function reserveSupplyAt(r: KlendReserve, at: ReadAt): number {
  const { borrowed, supply, utilization } = lastRefresh(r);
  const trueApr = r.interestRateBasis === 1;
  const units = trueApr
    ? r.lastUpdateTs === 0
      ? 0
      : Math.max(0, at.unix - r.lastUpdateTs)
    : Math.max(0, at.slot - r.lastUpdateSlot);
  const rate = curveRate(r.curve, utilization);
  if (units === 0 || borrowed === 0 || rate === null) return supply;
  const perYear = trueApr ? SECONDS_PER_YEAR : SLOTS_PER_YEAR;
  const host = r.hostFixedInterestRateBps / 10_000;
  const newDebt = borrowed * compounded(rate + host, units, perYear);
  const hostFee = borrowed * compounded(host, units, perYear) - borrowed;
  const net = newDebt - borrowed - hostFee;
  return supply + (newDebt - borrowed) - net * (r.protocolTakeRatePct / 100) - hostFee;
}

/** Liquidity (base units) one cToken redeems for at `at`; 1 when the reserve has no cTokens. */
export function ctokenRate(r: KlendReserve, at: ReadAt): number {
  const supply = reserveSupplyAt(r, at);
  return r.ctokenSupply === 0n || supply <= 0 ? 1 : supply / Number(r.ctokenSupply);
}

/**
 * Supply and borrow APY of a reserve now, from its curve at the stored utilization: borrow APR =
 * curve + host fixed rate, supply APR = utilization × curve rate × (1 − protocol take), each
 * compounded per slot (the SDK's calculateAPYFromAPR). Reserve reward drips are not in it. Only
 * for TrueApr reserves: a Legacy reserve's realised rate depends on the observed slot time, so it
 * gets null.
 */
export function reserveRates(r: KlendReserve): { supplyApy: number; borrowApy: number } | null {
  if (r.interestRateBasis !== 1) return null;
  const { utilization } = lastRefresh(r);
  const rate = curveRate(r.curve, utilization);
  if (rate === null) return null;
  return {
    borrowApy: apy(rate + r.hostFixedInterestRateBps / 10_000),
    supplyApy: apy(utilization * rate * (1 - r.protocolTakeRatePct / 100)),
  };
}

export interface ReserveFacts {
  utilization: number | null;
  /** Total supply in whole tokens. */
  totalSupply: number;
}

export function reserveFacts(r: KlendReserve): ReserveFacts {
  const { supply, utilization } = lastRefresh(r);
  return {
    utilization: supply > 0 ? utilization : null,
    totalSupply: supply / 10 ** r.decimals,
  };
}

export interface KvaultHoldings {
  /** Whole deposit tokens. */
  available: number;
  invested: number;
  /** available + invested: what the vault holds, pending fees included (Kamino's "tokens"). */
  aum: number;
  pendingFees: number;
  /** Whole tokens per reserve, in allocation order. */
  perReserve: { reserve: string; tokens: number }[];
  /** Net AUM per issued share; null when no share is issued. */
  tokensPerShare: number | null;
  /** Oldest last-refresh time (unix seconds) of a reserve the vault holds cTokens of; null if none. */
  oldestReserveTs: number | null;
}

/**
 * Holdings of a vault from its state and the reserves it lends into, valued at `at`. Null when a
 * reserve the vault holds cTokens of is missing (a figure without it would be wrong).
 */
export function kvaultHoldings(
  v: KvaultState,
  reserves: ReadonlyMap<string, KlendReserve>,
  at: ReadAt,
): KvaultHoldings | null {
  const scale = 10 ** v.tokenDecimals;
  const perReserve: KvaultHoldings['perReserve'] = [];
  let invested = 0;
  let oldest: number | null = null;
  for (const a of v.allocations) {
    if (a.ctokens === 0n) {
      perReserve.push({ reserve: a.reserve, tokens: 0 });
      continue;
    }
    const r = reserves.get(a.reserve);
    if (!r) return null;
    const tokens = (Number(a.ctokens) * ctokenRate(r, at)) / scale;
    invested += tokens;
    perReserve.push({ reserve: a.reserve, tokens });
    const ts = r.lastUpdateTs || null;
    if (ts !== null && (oldest === null || ts < oldest)) oldest = ts;
  }
  const available = Number(v.tokenAvailable) / scale;
  const pendingFees = Number(v.pendingFeesSf) / SF / scale;
  const aum = available + invested;
  const shares = Number(v.sharesIssued) / 10 ** v.sharesDecimals;
  return {
    available,
    invested,
    aum,
    pendingFees,
    perReserve,
    tokensPerShare: shares > 0 ? (aum - pendingFees) / shares : null,
    oldestReserveTs: oldest,
  };
}

/** Base units to whole tokens; u64::MAX (no cap) is null. */
export const capTokens = (raw: bigint, decimals: number): number | null =>
  raw === U64_MAX ? null : Number(raw) / 10 ** decimals;

export interface MintPrice {
  usd: number;
  /** The reserve whose stored oracle price this is. */
  reserve: string;
  /** Unix seconds the reserve last stored it. */
  asOf: number;
}

/** A stored reserve price older than this is not used (the vault then counts as unpriced). */
export const MINT_PRICE_MAX_AGE_S = 7 * 86_400;

/**
 * USD price per mint from the reserves read: the oracle price klend stored on the reserve of that
 * mint refreshed most recently (ties: lowest reserve address), so every vault of one token uses the
 * same price. Prices older than MINT_PRICE_MAX_AGE_S at `nowUnix` are skipped.
 */
export function mintPrices(
  reserves: Iterable<KlendReserve>,
  nowUnix: number,
): Map<string, MintPrice> {
  const out = new Map<string, MintPrice>();
  for (const r of reserves) {
    if (!(r.marketPrice > 0) || r.marketPriceTs <= 0) continue;
    if (nowUnix - r.marketPriceTs > MINT_PRICE_MAX_AGE_S) continue;
    const cur = out.get(r.mint);
    if (
      !cur ||
      r.marketPriceTs > cur.asOf ||
      (r.marketPriceTs === cur.asOf && r.address < cur.reserve)
    )
      out.set(r.mint, { usd: r.marketPrice, reserve: r.address, asOf: r.marketPriceTs });
  }
  return out;
}
