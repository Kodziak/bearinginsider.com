import { z } from 'zod';

/**
 * Facts derived from on-chain logs already stored in raw_logs: Midas redemption timing, Midas
 * deposit detail, NAV feed cadence and Atoma vault history. Pure functions only: the indexer
 * pipeline `derived-facts` reads the rows, calls these and stores one snapshot per kind in
 * api_snapshots. Nothing here rates anything; every number is a count, a duration or a sum.
 */

export const DERIVED_MIDAS_REDEMPTIONS_SOURCE = 'derived:midas-redemptions';
export const DERIVED_MIDAS_DEPOSITS_SOURCE = 'derived:midas-deposits';
export const DERIVED_NAV_CADENCE_SOURCE = 'derived:nav-cadence';
export const DERIVED_ATOMA_HISTORY_SOURCE = 'derived:atoma-history';

/** The recent window every derived number is shown for, next to all time. */
export const DERIVED_WINDOW_DAYS = 90;

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

/* ---------- statistics ---------- */

/** Linear-interpolation percentile (p in 0..1) of an ascending-sorted array. Null when empty. */
export function percentile(sortedAsc: number[], p: number): number | null {
  const n = sortedAsc.length;
  if (n === 0) return null;
  if (n === 1) return sortedAsc[0]!;
  const pos = Math.min(1, Math.max(0, p)) * (n - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sortedAsc[lo]! + (sortedAsc[hi]! - sortedAsc[lo]!) * (pos - lo);
}

export function medianOf(values: number[]): number | null {
  return percentile(
    values.toSorted((a, b) => a - b),
    0.5,
  );
}

const round = (v: number | null, digits = 2): number | null =>
  v === null ? null : Math.round(v * 10 ** digits) / 10 ** digits;

/* ---------- Midas redemptions ---------- */

/**
 * A redemption request, from RedeemRequest or RedeemRequestWithCustomRecipient. `vault` is
 * "chainId:address" (lowercase): requestId is a per-vault counter (currentRequestId in
 * RedemptionVault.sol), so the pair key is vault + requestId, never requestId alone.
 */
export interface RedemptionRequest {
  vault: string;
  requestId: string;
  at: number;
  /** address(0) means fiat: the contract only marks it processed, the payout is off-chain. */
  tokenOut: string | null;
}

/**
 * ApproveRequest and SafeApproveRequest both run _approveRequest (the same transfer of tokenOut
 * from the request redeemer to the user, then status Processed); RejectRequest sets Canceled.
 */
export interface RedemptionDecision {
  vault: string;
  requestId: string;
  at: number;
  kind: 'approve' | 'reject';
}

export type RedemptionStatus = 'approved' | 'rejected' | 'open';

export interface PairedRedemption {
  vault: string;
  requestId: string;
  requestedAt: number;
  status: RedemptionStatus;
  decidedAt: number | null;
  /** Hours from request to approval; only for approved requests. */
  hours: number | null;
  fiat: boolean;
}

export interface PairResult {
  paired: PairedRedemption[];
  /** Decisions whose request log is not in the data (request before the indexed range). */
  decisionsWithoutRequest: number;
  /** Decisions dated before their request, dropped from the timing. */
  decisionsBeforeRequest: number;
}

/**
 * Pairs requests with the first decision on the same (vault, requestId). Contract rule: a request
 * is Pending until one approve or reject, after which it cannot be touched again, so one decision
 * per request is expected. If a log appears twice (re-ingest) the earliest wins.
 */
export function pairRedemptions(
  requests: RedemptionRequest[],
  decisions: RedemptionDecision[],
): PairResult {
  const key = (vault: string, id: string) => `${vault}#${id}`;
  const first = new Map<string, RedemptionDecision>();
  for (const d of decisions) {
    const k = key(d.vault, d.requestId);
    const prev = first.get(k);
    if (!prev || d.at < prev.at) first.set(k, d);
  }
  const seen = new Set<string>();
  const paired: PairedRedemption[] = [];
  let decisionsBeforeRequest = 0;
  for (const r of requests) {
    const k = key(r.vault, r.requestId);
    if (seen.has(k)) continue;
    seen.add(k);
    const d = first.get(k);
    const fiat = r.tokenOut?.toLowerCase() === ZERO_ADDRESS;
    if (!d) {
      paired.push({
        vault: r.vault,
        requestId: r.requestId,
        requestedAt: r.at,
        status: 'open',
        decidedAt: null,
        hours: null,
        fiat,
      });
      continue;
    }
    if (d.at < r.at) {
      decisionsBeforeRequest++;
      continue;
    }
    paired.push({
      vault: r.vault,
      requestId: r.requestId,
      requestedAt: r.at,
      status: d.kind === 'approve' ? 'approved' : 'rejected',
      decidedAt: d.at,
      hours: d.kind === 'approve' ? (d.at - r.at) / HOUR_MS : null,
      fiat,
    });
  }
  let decisionsWithoutRequest = 0;
  for (const k of first.keys()) if (!seen.has(k)) decisionsWithoutRequest++;
  return { paired, decisionsWithoutRequest, decisionsBeforeRequest };
}

export const redemptionStatsSchema = z.object({
  requests: z.number(),
  approved: z.number(),
  rejected: z.number(),
  open: z.number(),
  /** Requests paid in fiat off-chain (tokenOut address(0)); approval there is a status change. */
  fiatRequests: z.number(),
  medianHours: z.number().nullable(),
  p90Hours: z.number().nullable(),
  /** Age of the oldest request still open, in hours. */
  oldestOpenHours: z.number().nullable(),
  /** RedeemInstant and RedeemInstantWithCustomRecipient in the same window. */
  instant: z.number(),
});
export type RedemptionStats = z.infer<typeof redemptionStatsSchema>;

/**
 * Counts and timing for requests made inside the window (all time when `sinceMs` is null).
 * The window is by request time, so recent requests still open pull the median down until they
 * are decided; `open` is shown next to it for that reason.
 */
export function summarizeRedemptions(
  paired: PairedRedemption[],
  nowMs: number,
  sinceMs: number | null,
  instant: number,
): RedemptionStats {
  const rows = sinceMs === null ? paired : paired.filter((p) => p.requestedAt >= sinceMs);
  const hours = rows
    .filter((p) => p.status === 'approved' && p.hours !== null)
    .map((p) => p.hours!)
    .toSorted((a, b) => a - b);
  const open = rows.filter((p) => p.status === 'open');
  const oldest = open.length ? Math.min(...open.map((p) => p.requestedAt)) : null;
  return {
    requests: rows.length,
    approved: rows.filter((p) => p.status === 'approved').length,
    rejected: rows.filter((p) => p.status === 'rejected').length,
    open: open.length,
    fiatRequests: rows.filter((p) => p.fiat).length,
    medianHours: round(percentile(hours, 0.5)),
    p90Hours: round(percentile(hours, 0.9)),
    oldestOpenHours: oldest === null ? null : round((nowMs - oldest) / HOUR_MS, 1),
    instant,
  };
}

const vaultRef = z.object({ chainId: z.number(), address: z.string() });

export const midasRedemptionsSnapshotSchema = z.object({
  computedAt: z.string(),
  windowDays: z.number(),
  products: z.array(
    z.object({
      slug: z.string(),
      vaults: z.array(vaultRef),
      /** False while any of its redemption vaults is still backfilling: numbers are then null. */
      complete: z.boolean(),
      last90d: redemptionStatsSchema.nullable(),
      allTime: redemptionStatsSchema.nullable(),
    }),
  ),
  overall: z.object({
    products: z.number(),
    last90d: redemptionStatsSchema,
    allTime: redemptionStatsSchema,
  }),
  /** Decisions with no request in the data: the pairing is partial for these. */
  decisionsWithoutRequest: z.number(),
  decisionsBeforeRequest: z.number(),
});
export type MidasRedemptionsSnapshot = z.infer<typeof midasRedemptionsSnapshotSchema>;

/* ---------- Midas deposits ---------- */

/** One SQL group: a product's deposits of one token via one route, in or out of the window. */
export interface DepositGroupRow {
  slug: string;
  chainId: number;
  tokenIn: string;
  kind: 'instant' | 'request';
  recent: boolean;
  deposits: number;
  /** Sums in token units (the event reports 18-decimal amounts; already divided by 1e18). */
  amount: number;
  fee: number;
  feeDeposits: number;
}

export interface DepositUserRow {
  slug: string;
  allTime: number;
  recent: number;
}

/** Tokens treated as one US dollar per unit when summing fees; anything else stays in its own units. */
export const USD_STABLE_SYMBOLS = new Set(['USDC', 'USDT', 'DAI']);

export const depositTokenSchema = z.object({
  chainId: z.number(),
  address: z.string(),
  symbol: z.string().nullable(),
  deposits: z.number(),
  amount: z.number(),
  fee: z.number(),
  feeDeposits: z.number(),
});

export const depositWindowSchema = z.object({
  deposits: z.number(),
  instant: z.number(),
  request: z.number(),
  depositors: z.number(),
  /** Deposits that paid a non-zero fee. */
  withFee: z.number(),
  /** Fees in US dollars, summed over USDC, USDT and DAI deposits only; null when none paid. */
  feeUsdStable: z.number().nullable(),
  tokens: z.array(depositTokenSchema),
});
export type DepositWindow = z.infer<typeof depositWindowSchema>;

export const midasDepositsSnapshotSchema = z.object({
  computedAt: z.string(),
  windowDays: z.number(),
  products: z.array(
    z.object({
      slug: z.string(),
      complete: z.boolean(),
      last90d: depositWindowSchema.nullable(),
      allTime: depositWindowSchema.nullable(),
    }),
  ),
});
export type MidasDepositsSnapshot = z.infer<typeof midasDepositsSnapshotSchema>;

/** symbols is keyed by "chainId:address" (lowercase). */
export function buildDepositWindow(
  rows: DepositGroupRow[],
  depositors: number,
  symbols: Map<string, string>,
): DepositWindow {
  const byToken = new Map<string, z.infer<typeof depositTokenSchema>>();
  let instant = 0;
  let request = 0;
  let withFee = 0;
  let feeUsd = 0;
  let feeUsdSeen = false;
  for (const r of rows) {
    if (r.kind === 'instant') instant += r.deposits;
    else request += r.deposits;
    withFee += r.feeDeposits;
    const k = `${r.chainId}:${r.tokenIn.toLowerCase()}`;
    const symbol = symbols.get(k) ?? null;
    if (symbol && USD_STABLE_SYMBOLS.has(symbol) && r.fee > 0) {
      feeUsd += r.fee;
      feeUsdSeen = true;
    }
    const t = byToken.get(k) ?? {
      chainId: r.chainId,
      address: r.tokenIn.toLowerCase(),
      symbol,
      deposits: 0,
      amount: 0,
      fee: 0,
      feeDeposits: 0,
    };
    t.deposits += r.deposits;
    t.amount += r.amount;
    t.fee += r.fee;
    t.feeDeposits += r.feeDeposits;
    byToken.set(k, t);
  }
  return {
    deposits: instant + request,
    instant,
    request,
    depositors,
    withFee,
    feeUsdStable: feeUsdSeen ? feeUsd : null,
    tokens: [...byToken.values()].toSorted((a, b) => b.deposits - a.deposits),
  };
}

/* ---------- NAV feed cadence ---------- */

export const cadenceWindowSchema = z.object({
  updates: z.number(),
  /** Median hours between consecutive updates; null with fewer than two updates. */
  medianIntervalHours: z.number().nullable(),
  longestGapHours: z.number().nullable(),
  longestGapEndedAt: z.string().nullable(),
});
export type CadenceWindow = z.infer<typeof cadenceWindowSchema>;

export const navCadenceSnapshotSchema = z.object({
  computedAt: z.string(),
  windowDays: z.number(),
  feeds: z.array(
    z.object({
      slug: z.string(),
      chainId: z.number(),
      address: z.string(),
      complete: z.boolean(),
      lastUpdateAt: z.string().nullable(),
      last90d: cadenceWindowSchema.nullable(),
      allTime: cadenceWindowSchema.nullable(),
    }),
  ),
});
export type NavCadenceSnapshot = z.infer<typeof navCadenceSnapshotSchema>;

/**
 * Observed spacing of on-chain updates. `times` are block times in ms (any order). With `sinceMs`
 * only gaps that end inside the window count (the gap that crosses the window start is included,
 * because the update before it is real). This is what happened, not a promised heartbeat.
 */
export function observedCadence(times: number[], sinceMs: number | null): CadenceWindow {
  const t = times.toSorted((a, b) => a - b);
  const gaps: { hours: number; end: number }[] = [];
  for (let i = 1; i < t.length; i++) {
    if (sinceMs !== null && t[i]! < sinceMs) continue;
    gaps.push({ hours: (t[i]! - t[i - 1]!) / HOUR_MS, end: t[i]! });
  }
  const updates = sinceMs === null ? t.length : t.filter((x) => x >= sinceMs).length;
  if (gaps.length === 0) {
    return { updates, medianIntervalHours: null, longestGapHours: null, longestGapEndedAt: null };
  }
  const longest = gaps.reduce((a, b) => (b.hours > a.hours ? b : a));
  return {
    updates,
    medianIntervalHours: round(medianOf(gaps.map((g) => g.hours))),
    longestGapHours: round(longest.hours),
    longestGapEndedAt: new Date(longest.end).toISOString(),
  };
}

/* ---------- Atoma history ---------- */

const ATOMA_SCALE = 1e12;

export interface AtomaLog {
  slug: string;
  at: number;
  txHash: string;
  logIndex: number;
  args: Record<string, unknown>;
}

export const atomaHistorySnapshotSchema = z.object({
  computedAt: z.string(),
  vaults: z.array(
    z.object({
      slug: z.string(),
      chainId: z.number(),
      address: z.string(),
      complete: z.boolean(),
      fees: z.object({
        count: z.number(),
        totalFeeShares: z.number(),
        /** Sum of feeShares times the high-water mark each charge set, in USDC. */
        totalValueUsdc: z.number(),
        first: z.string().nullable(),
        last: z.string().nullable(),
        byMonth: z.array(
          z.object({
            month: z.string(),
            count: z.number(),
            feeShares: z.number(),
            valueUsdc: z.number(),
          }),
        ),
        recent: z.array(
          z.object({
            at: z.string(),
            txHash: z.string(),
            feeShares: z.number(),
            newHwm: z.number(),
            valueUsdc: z.number(),
          }),
        ),
      }),
      caps: z.array(
        z.object({
          at: z.string(),
          txHash: z.string(),
          /** USDC. Null for the first change seen: the earlier value is not in the data. */
          oldCap: z.number().nullable(),
          newCap: z.number(),
        }),
      ),
      upgrades: z.array(
        z.object({ at: z.string(), txHash: z.string(), implementation: z.string() }),
      ),
      epochs: z.array(
        z.object({
          epoch: z.number(),
          requests: z.number(),
          requestedShares: z.number(),
          /** From EpochSettled; null while the epoch is not settled. */
          settledShares: z.number().nullable(),
          settlementNav: z.number().nullable(),
          settledAt: z.string().nullable(),
        }),
      ),
    }),
  ),
});
export type AtomaHistorySnapshot = z.infer<typeof atomaHistorySnapshotSchema>;
export type AtomaVaultHistory = AtomaHistorySnapshot['vaults'][number];

const num = (v: unknown): number => {
  if (typeof v === 'bigint') return Number(v);
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const iso = (ms: number) => new Date(ms).toISOString();

export interface AtomaInput {
  fees: AtomaLog[];
  caps: AtomaLog[];
  upgrades: AtomaLog[];
  withdrawals: AtomaLog[];
  settled: AtomaLog[];
}

/** One vault's history from its decoded logs. Shares and the high-water mark have 12 decimals. */
export function buildAtomaVaultHistory(
  input: AtomaInput,
  maxRecentFees = 20,
  maxEpochs = 30,
): Pick<AtomaVaultHistory, 'fees' | 'caps' | 'upgrades' | 'epochs'> {
  const order = (a: AtomaLog, b: AtomaLog) => a.at - b.at || a.logIndex - b.logIndex;

  const fees = input.fees.toSorted(order).map((l) => {
    const feeShares = num(l.args.feeShares) / ATOMA_SCALE;
    const newHwm = num(l.args.newHwm) / ATOMA_SCALE;
    return { at: l.at, txHash: l.txHash, feeShares, newHwm, valueUsdc: feeShares * newHwm };
  });
  const months = new Map<string, { count: number; feeShares: number; valueUsdc: number }>();
  for (const f of fees) {
    const m = iso(f.at).slice(0, 7);
    const cur = months.get(m) ?? { count: 0, feeShares: 0, valueUsdc: 0 };
    cur.count++;
    cur.feeShares += f.feeShares;
    cur.valueUsdc += f.valueUsdc;
    months.set(m, cur);
  }

  let prevCap: number | null = null;
  const caps = input.caps.toSorted(order).map((l) => {
    const newCap = num(l.args.newCap) / 1e6;
    const row = { at: iso(l.at), txHash: l.txHash, oldCap: prevCap, newCap };
    prevCap = newCap;
    return row;
  });

  const upgrades = input.upgrades.toSorted(order).map((l) => ({
    at: iso(l.at),
    txHash: l.txHash,
    implementation: String(l.args.implementation ?? '').toLowerCase(),
  }));

  const epochs = new Map<
    number,
    {
      requests: number;
      requestedShares: number;
      settledShares: number | null;
      settlementNav: number | null;
      settledAt: string | null;
    }
  >();
  const epoch = (id: number) => {
    const cur = epochs.get(id) ?? {
      requests: 0,
      requestedShares: 0,
      settledShares: null,
      settlementNav: null,
      settledAt: null,
    };
    epochs.set(id, cur);
    return cur;
  };
  for (const l of input.withdrawals) {
    const e = epoch(num(l.args.settlementEpoch));
    e.requests++;
    e.requestedShares += num(l.args.shares) / ATOMA_SCALE;
  }
  for (const l of input.settled) {
    const e = epoch(num(l.args.epochId));
    e.settledShares = num(l.args.totalShares) / ATOMA_SCALE;
    e.settlementNav = num(l.args.settlementNav) / ATOMA_SCALE;
    e.settledAt = iso(l.at);
  }

  return {
    fees: {
      count: fees.length,
      totalFeeShares: fees.reduce((s, f) => s + f.feeShares, 0),
      totalValueUsdc: fees.reduce((s, f) => s + f.valueUsdc, 0),
      first: fees[0] ? iso(fees[0].at) : null,
      last: fees.length ? iso(fees[fees.length - 1]!.at) : null,
      byMonth: [...months].map(([month, v]) => ({ month, ...v })),
      recent: fees
        .slice(-maxRecentFees)
        .toReversed()
        .map((f) => ({ ...f, at: iso(f.at) })),
    },
    caps: caps.toReversed(),
    upgrades: upgrades.toReversed(),
    epochs: [...epochs]
      .map(([id, v]) => ({ epoch: id, ...v }))
      .toSorted((a, b) => b.epoch - a.epoch)
      .slice(0, maxEpochs),
  };
}

export { DAY_MS as DERIVED_DAY_MS };
