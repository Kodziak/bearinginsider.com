import { base58 } from './jupiter-lend';
import type { MintPrice } from './kamino-chain';

/**
 * Kamino farms (Solana) read from the chain: the reward rate of a vault's farm and the holders of a
 * vault's shares, pure (no RPC). The indexer pipeline `kamino-vaults` fetches the accounts.
 *
 * Program and layouts: github.com/Kamino-Finance/kfarms at KFARMS_COMMIT,
 * programs/kfarms/src/state.rs (`FarmState`, `RewardInfo`, `UserState`; zero-copy repr(C), sizes in
 * utils/consts.rs; offsets below include the 8-byte account discriminator).
 *
 * Reward APY, as farms-sdk's calculateFarmIncentivesApy does it, with the rate the program issues
 * (`RewardScheduleCurve::get_current_rps`, farm_operations.rs `refresh_global_reward`):
 *   tokens a year = rps / 10^rewards_per_second_decimals / 10^reward decimals × seconds a year
 *   APY = tokens a year × reward token USD ÷ (active stake / 10^18 / 10^share decimals × USD per share)
 * A reward with nothing left to issue (`rewards_available` 0) or a rate of 0 adds nothing. A farm
 * the program would issue differently (time unit slots, a scope oracle price, a constant-per-stake
 * reward, a delegated stake) is not computed here (`unsupported`), so the caller can say so.
 * Simple rate, not compounded (the SDK's figure is the same).
 *
 * Holders: owners of a non-zero token account of the shares mint, plus owners of a farm
 * `UserState` with active or pending stake (shares staked in the farm sit in the farm's own token
 * account, so its authority is left out). Kamino's API count was the same, or within one holder
 * (read some minutes apart), on every listed vault on 2026-12-18.
 */

export const KFARMS_PROGRAM = 'FarmsPZpWu9i7Kky8tPN37rs2TpmMrAZrC7S7vJa91Hr';
export const KFARMS_COMMIT = 'bfa186034ba8ecd36e7faf27cae6b38ee24d0bc4';
export const KFARMS_STATE_URL = `https://github.com/Kamino-Finance/kfarms/blob/${KFARMS_COMMIT}/programs/kfarms/src/state.rs`;
export const SPL_TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';

export const FARM_STATE_SIZE = 8_336;
export const FARM_STATE_DISCRIMINATOR = [198, 102, 216, 74, 63, 66, 163, 190] as const;
export const USER_STATE_SIZE = 920;
/** UserState.farm_state, for a memcmp filter. */
export const USER_STATE_FARM_OFFSET = 16;
/** Slice of a UserState read per account: owner (48) through pending_deposit_stake_scaled (424..440). */
export const USER_STATE_SLICE = { offset: 48, length: 392 } as const;
/** SPL token account: mint at 0 (memcmp), owner at 32 and amount at 64 (the slice read). */
export const TOKEN_ACCOUNT_SIZE = 165;
export const TOKEN_ACCOUNT_SLICE = { offset: 32, length: 40 } as const;

const REWARDS = 10;
const REWARD_SIZE = 704;
const REWARDS_AT = 192;
const CURVE_POINTS = 20;
const DEFAULT_PUBKEY = '11111111111111111111111111111111';
const U64_MAX = 2n ** 64n - 1n;
const WAD = 10 ** 18;
const SECONDS_PER_YEAR = 365 * 86_400;

const view = (d: Uint8Array) => new DataView(d.buffer, d.byteOffset, d.byteLength);
const u64 = (d: Uint8Array, o: number) => view(d).getBigUint64(o, true);
const u128 = (d: Uint8Array, o: number) => u64(d, o) + (u64(d, o + 8) << 64n);
const key = (d: Uint8Array, o: number) => base58(d.subarray(o, o + 32));
const orNull = (k: string) => (k === DEFAULT_PUBKEY ? null : k);

export interface FarmReward {
  mint: string;
  decimals: number;
  /** Base units the farm still has to issue. */
  available: bigint;
  /** Rate schedule: from `tsStart` on, `rate` per time unit (scaled by 10^rpsDecimals). */
  curve: { tsStart: bigint; rate: bigint }[];
  /** 0 proportional (rate shared by the stake), 1 constant (rate per staked unit). */
  rewardType: number;
  rpsDecimals: number;
}

export interface FarmState {
  address: string;
  /** Mint staked in the farm (default key on delegated farms). */
  stakeMint: string | null;
  stakeDecimals: number;
  rewards: FarmReward[];
  totalStaked: bigint;
  /** Active stake, 10^18-scaled on a farm without a delegate (raw on a delegated farm). */
  activeStakeScaled: bigint;
  farmVault: string;
  farmVaultsAuthority: string;
  delegateAuthority: string | null;
  /** 0 seconds, 1 slots. */
  timeUnit: number;
  frozen: boolean;
  /** u64::MAX when the farm uses no scope oracle price. */
  scopePriceId: bigint;
  vaultId: string | null;
}

/** One `FarmState` account; null when the size or discriminator does not match. */
export function decodeFarmState(address: string, data: Uint8Array): FarmState | null {
  if (data.length !== FARM_STATE_SIZE || !FARM_STATE_DISCRIMINATOR.every((b, i) => data[i] === b))
    return null;
  const rewards: FarmReward[] = [];
  for (let i = 0; i < REWARDS; i++) {
    const o = REWARDS_AT + i * REWARD_SIZE;
    const mint = key(data, o);
    if (mint === DEFAULT_PUBKEY) continue;
    const curve: FarmReward['curve'] = [];
    for (let p = 0; p < CURVE_POINTS; p++) {
      const tsStart = u64(data, o + 160 + p * 16);
      if (tsStart === U64_MAX) break;
      curve.push({ tsStart, rate: u64(data, o + 168 + p * 16) });
    }
    rewards.push({
      mint,
      decimals: Number(u64(data, o + 32)),
      available: u64(data, o + 152),
      curve,
      rewardType: data[o + 536]!,
      rpsDecimals: data[o + 537]!,
    });
  }
  return {
    address,
    stakeMint: orNull(key(data, 72)),
    stakeDecimals: Number(u64(data, 104)),
    rewards,
    totalStaked: u64(data, 7_248),
    activeStakeScaled: u128(data, 7_408),
    farmVault: key(data, 7_256),
    farmVaultsAuthority: key(data, 7_288),
    delegateAuthority: orNull(key(data, 7_328)),
    timeUnit: data[7_360]!,
    frozen: data[7_361] !== 0,
    scopePriceId: u64(data, 7_568),
    vaultId: orNull(key(data, 7_680)),
  };
}

/**
 * The program's current rate: the last curve point that has started (get_current_rps); 0 before
 * the first point starts (the program issues nothing then).
 */
export function currentRate(r: FarmReward, nowUnix: number): bigint {
  const now = BigInt(Math.floor(nowUnix));
  let rate = 0n;
  for (const p of r.curve) if (p.tsStart <= now) rate = p.rate;
  return rate;
}

export interface FarmRewardApy {
  mint: string;
  /** Whole reward tokens issued a year at the current rate; 0 when nothing is left to issue. */
  perYear: number;
  /** USD price used, null when the mint has none (then `apy` is null). */
  usd: number | null;
  /** The Kamino Lend reserve whose stored oracle price `usd` is. */
  priceReserve: string | null;
  priceAsOf: number | null;
  apy: number | null;
}

export type FarmApy =
  | {
      ok: true;
      /** Sum over the rewards; null when a reward that is issuing has no price. */
      apy: number | null;
      /** Shares staked (whole) and their USD value at `sharePriceUsd`. */
      staked: number;
      stakedUsd: number;
      rewards: FarmRewardApy[];
    }
  | { ok: false; unsupported: string };

/**
 * Reward APY of a vault's farm: what the farm issues a year at its current rate, in USD, over the
 * USD value of the shares staked in it. `sharePriceUsd` is tokens per share × the deposit token's
 * USD price; `prices` the reward mints' prices.
 */
export function farmApy(
  farm: FarmState,
  sharesDecimals: number,
  sharePriceUsd: number,
  prices: ReadonlyMap<string, MintPrice>,
  nowUnix: number,
): FarmApy {
  if (farm.timeUnit !== 0) return { ok: false, unsupported: 'issues per slot' };
  if (farm.scopePriceId !== U64_MAX) return { ok: false, unsupported: 'scope oracle price' };
  if (farm.delegateAuthority) return { ok: false, unsupported: 'delegated stake' };
  const staked = Number(farm.activeStakeScaled) / WAD / 10 ** sharesDecimals;
  const stakedUsd = staked * sharePriceUsd;
  const rewards: FarmRewardApy[] = [];
  for (const r of farm.rewards) {
    const rate = currentRate(r, nowUnix);
    const issuing = rate > 0n && r.available > 0n;
    if (issuing && r.rewardType !== 0) return { ok: false, unsupported: 'constant reward' };
    const perYear = issuing
      ? (Number(rate) / 10 ** r.rpsDecimals / 10 ** r.decimals) * SECONDS_PER_YEAR
      : 0;
    const price = prices.get(r.mint) ?? null;
    rewards.push({
      mint: r.mint,
      perYear,
      usd: price?.usd ?? null,
      priceReserve: price?.reserve ?? null,
      priceAsOf: price?.asOf ?? null,
      apy: perYear === 0 ? 0 : price && stakedUsd > 0 ? (perYear * price.usd) / stakedUsd : null,
    });
  }
  const apy = rewards.some((r) => r.apy === null)
    ? null
    : rewards.reduce((a, r) => a + (r.apy ?? 0), 0);
  return { ok: true, apy, staked, stakedUsd, rewards };
}

/** Reward mints of a farm that issue now (they need a price). */
export const issuingMints = (farm: FarmState, nowUnix: number): string[] =>
  farm.rewards.filter((r) => r.available > 0n && currentRate(r, nowUnix) > 0n).map((r) => r.mint);

/** Owner and amount from a token-account slice (TOKEN_ACCOUNT_SLICE). */
export function tokenSlice(slice: Uint8Array): { owner: string; amount: bigint } | null {
  if (slice.length < TOKEN_ACCOUNT_SLICE.length) return null;
  return { owner: key(slice, 0), amount: u64(slice, 32) };
}

/** Owner and staked amounts from a UserState slice (USER_STATE_SLICE). */
export function userStateSlice(
  slice: Uint8Array,
): { owner: string; active: bigint; pending: bigint } | null {
  if (slice.length < USER_STATE_SLICE.length) return null;
  // active_stake_scaled at 408 and pending_deposit_stake_scaled at 424, relative to the slice at 48.
  return { owner: key(slice, 0), active: u128(slice, 360), pending: u128(slice, 376) };
}

/**
 * Holders of a vault's shares: owners of a non-zero token account, plus owners staking in the
 * vault's farm, counted once; `custody` (the farm's vault authority) is left out.
 */
export function countHolders(
  tokens: Iterable<{ owner: string; amount: bigint }>,
  stakers: Iterable<{ owner: string; active: bigint; pending: bigint }>,
  custody: ReadonlySet<string> = new Set(),
): number {
  const owners = new Set<string>();
  for (const t of tokens) if (t.amount > 0n && !custody.has(t.owner)) owners.add(t.owner);
  for (const s of stakers) if (s.active > 0n || s.pending > 0n) owners.add(s.owner);
  return owners.size;
}
