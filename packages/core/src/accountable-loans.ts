import { z } from 'zod';

/**
 * Accountable loan contracts, decoded on chain. Every field here comes from a getter or an event
 * that Sourcify lists in the verified ABI of the loan's current implementation
 * (AccountableOpenTerm, EarlyExitOpenTerm, AccountableYield; checked 2026-12-06). A loan whose
 * implementation is not verified is listed without terms: nothing is decoded that we cannot prove.
 *
 * Units, read against Accountable's own API on 2026-12-06:
 * - interestRate is in 1e6 units (67500 = 6.75%), the same unit as the API's `apy`.
 * - amounts are in the loan asset's base units (the API's asset_decimals).
 * - times are unix seconds; 0 means "not set".
 */
export const DERIVED_ACCOUNTABLE_LOANS_SOURCE = 'derived:accountable-loans';
export const ACCOUNTABLE_LOANS_VERSION = 1;
export const ACCOUNTABLE_RATE_UNIT = 1_000_000;

/** Event topic0 values (keccak of the signature in the verified ABI). */
export const LOAN_EVENT_TOPICS = {
  /** Borrowed(address indexed borrower, uint256 assets) */
  borrowed: '0xac59582e5396aca512fa873a2047e7f4c80f8f55d4a06cb34a78a0187f62719f',
  /** LoanRepaid(uint256 assets) */
  repaid: '0x9a7851747cd7ffb3fe0a32caf3da48b31f27cebe131267051640f8b72fc47186',
  /** InterestPaid(address indexed borrower, totalAmount, interestPenalty, performanceFee, establishmentFee, managementFee, paymentInterval) */
  interestPaid: '0xb08326ecaafdb1056928a680412b2705ba3e2f4ed619bd818de3c00e0f29ec6f',
} as const;

/** Names inside the `loan()` struct that the decoder needs, in ABI order. */
export const LOAN_STRUCT_FIELDS = [
  'minDeposit',
  'minRedeem',
  'maxCapacity',
  'minCapacity',
  'reserveThreshold',
  'outstandingPrincipal',
  'outstandingInterest',
  'drawableFunds',
  'interestRate',
  'lateInterestPenalty',
  'claimableInterest',
  'interestInterval',
  'startTime',
  'termsSetTime',
  'termsUpdateTime',
  'duration',
  'depositPeriod',
  'acceptGracePeriod',
  'withdrawalPeriod',
  'lateInterestGracePeriod',
] as const;

/** Getters read from every verified loan, and the optional ones only some implementations have. */
export const REQUIRED_LOAN_GETTERS = ['loan', 'borrower', 'loanState', 'paused', 'asset', 'vault'];
export const OPTIONAL_LOAN_GETTERS = ['lastPaidTime', 'delinquencyStartTime'] as const;
export const REQUIRED_LOAN_EVENTS = ['Borrowed', 'LoanRepaid', 'InterestPaid'];

interface AbiItem {
  type?: string;
  name?: string;
  stateMutability?: string;
  inputs?: { type?: string; name?: string; components?: { name?: string }[] }[];
  outputs?: { type?: string; name?: string; components?: { name?: string }[] }[];
}

/**
 * Checks a Sourcify ABI against what the decoder assumes: the required getters exist with no
 * arguments, `loan()` returns the struct with exactly LOAN_STRUCT_FIELDS, and the three flow
 * events exist. Returns the optional getters the contract has, or null when the ABI does not fit.
 */
export function matchLoanAbi(abi: unknown): { optional: string[] } | null {
  if (!Array.isArray(abi)) return null;
  const items = abi as AbiItem[];
  const getter = (n: string) =>
    items.find(
      (i) =>
        i.type === 'function' &&
        i.name === n &&
        (i.inputs?.length ?? 0) === 0 &&
        (i.stateMutability === 'view' || i.stateMutability === 'pure'),
    );
  for (const n of REQUIRED_LOAN_GETTERS) if (!getter(n)) return null;
  const names = getter('loan')?.outputs?.[0]?.components?.map((c) => c.name) ?? [];
  if (names.length !== LOAN_STRUCT_FIELDS.length) return null;
  if (!LOAN_STRUCT_FIELDS.every((f, i) => names[i] === f)) return null;
  for (const e of REQUIRED_LOAN_EVENTS) {
    if (!items.some((i) => i.type === 'event' && i.name === e)) return null;
  }
  return { optional: OPTIONAL_LOAN_GETTERS.filter((n) => getter(n)) };
}

/* ------------------------------------------ decoding ------------------------------------------ */

const bigintString = z.string().regex(/^\d+$/);
const addr = z.string().regex(/^0x[0-9a-fA-F]{40}$/);

export const loanTermsSchema = z.object({
  borrower: addr,
  /** Raw loanState() value. The enum is not part of the ABI, so it is not labelled. */
  loanState: z.number().int(),
  paused: z.boolean(),
  asset: addr,
  vault: addr,
  /** Annual rate as a ratio (0.0675), interestRate / 1e6. */
  interestRate: z.number(),
  /** Seconds between interest payments. */
  interestIntervalSeconds: z.number(),
  /** Seconds. 0 = no fixed term set. */
  durationSeconds: z.number(),
  /** Unix seconds, null when 0. */
  startTime: z.number().nullable(),
  termsSetTime: z.number().nullable(),
  termsUpdateTime: z.number().nullable(),
  /** startTime + duration, only when both are set. */
  maturityAt: z.number().nullable(),
  depositPeriodSeconds: z.number(),
  acceptGracePeriodSeconds: z.number(),
  withdrawalPeriodSeconds: z.number(),
  lateInterestGracePeriodSeconds: z.number(),
  /** Amounts in asset base units, decimal strings. */
  minDeposit: bigintString,
  minRedeem: bigintString,
  maxCapacity: bigintString,
  minCapacity: bigintString,
  reserveThreshold: bigintString,
  outstandingPrincipal: bigintString,
  outstandingInterest: bigintString,
  drawableFunds: bigintString,
  claimableInterest: bigintString,
  /** Only on implementations that have the getter. */
  lastPaidTime: z.number().nullable(),
  delinquencyStartTime: z.number().nullable(),
});
export type LoanTerms = z.infer<typeof loanTermsSchema>;

const asBig = (v: unknown): bigint => {
  if (typeof v === 'bigint') return v;
  if (typeof v === 'number' || typeof v === 'string') return BigInt(v);
  throw new Error('loan field is not an integer');
};
const secs = (v: unknown): number => {
  const n = Number(asBig(v));
  if (!Number.isSafeInteger(n)) throw new Error('loan time out of range');
  return n;
};
const timeOrNull = (v: unknown): number | null => {
  const n = secs(v);
  return n === 0 ? null : n;
};

/**
 * The decoded return values of one verified loan (viem shapes: struct as an object, integers as
 * bigint). Pure and throws on a malformed struct, so a bad read is dropped, not shown.
 */
export function decodeLoanTerms(raw: {
  loan: Record<string, unknown>;
  borrower: string;
  loanState: number | bigint;
  paused: boolean;
  asset: string;
  vault: string;
  lastPaidTime?: bigint | number | null;
  delinquencyStartTime?: bigint | number | null;
}): LoanTerms {
  const l = raw.loan;
  const field = (n: (typeof LOAN_STRUCT_FIELDS)[number]) => {
    if (!(n in l)) throw new Error(`loan() has no ${n}`);
    return l[n];
  };
  const amount = (n: (typeof LOAN_STRUCT_FIELDS)[number]) => asBig(field(n)).toString();
  const startTime = timeOrNull(field('startTime'));
  const duration = secs(field('duration'));
  return loanTermsSchema.parse({
    borrower: raw.borrower,
    loanState: Number(raw.loanState),
    paused: raw.paused,
    asset: raw.asset,
    vault: raw.vault,
    interestRate: Number(asBig(field('interestRate'))) / ACCOUNTABLE_RATE_UNIT,
    interestIntervalSeconds: secs(field('interestInterval')),
    durationSeconds: duration,
    startTime,
    termsSetTime: timeOrNull(field('termsSetTime')),
    termsUpdateTime: timeOrNull(field('termsUpdateTime')),
    maturityAt: startTime !== null && duration > 0 ? startTime + duration : null,
    depositPeriodSeconds: secs(field('depositPeriod')),
    acceptGracePeriodSeconds: secs(field('acceptGracePeriod')),
    withdrawalPeriodSeconds: secs(field('withdrawalPeriod')),
    lateInterestGracePeriodSeconds: secs(field('lateInterestGracePeriod')),
    minDeposit: amount('minDeposit'),
    minRedeem: amount('minRedeem'),
    maxCapacity: amount('maxCapacity'),
    minCapacity: amount('minCapacity'),
    reserveThreshold: amount('reserveThreshold'),
    outstandingPrincipal: amount('outstandingPrincipal'),
    outstandingInterest: amount('outstandingInterest'),
    drawableFunds: amount('drawableFunds'),
    claimableInterest: amount('claimableInterest'),
    lastPaidTime: raw.lastPaidTime == null ? null : timeOrNull(raw.lastPaidTime),
    delinquencyStartTime:
      raw.delinquencyStartTime == null ? null : timeOrNull(raw.delinquencyStartTime),
  });
}

/* --------------------------------------------- flows -------------------------------------------- */

export const loanFlowsSchema = z.object({
  /** Sum of Borrowed.assets, asset base units. */
  borrowed: bigintString,
  borrowEvents: z.number().int(),
  /** Sum of LoanRepaid.assets. */
  repaid: bigintString,
  repayEvents: z.number().int(),
  /** Sum of InterestPaid.totalAmount. */
  interestPaid: bigintString,
  interestPayments: z.number().int(),
  /** Block time (unix seconds) of the latest InterestPaid event. */
  lastInterestPaidAt: z.number().nullable(),
  /** Last block the loan's logs are indexed to. */
  throughBlock: z.number().int(),
  /** False while the log backfill is still running; the sums are then hidden. */
  complete: z.boolean(),
});
export type LoanFlows = z.infer<typeof loanFlowsSchema>;

export interface LoanLog {
  topic0: string | null;
  /** Hex data, 0x-prefixed. */
  data: string;
  /** Unix seconds. */
  blockTime: number;
}

/** First 32-byte word of the data, or the n-th. */
function word(data: string, n: number): bigint | null {
  const hex = data.startsWith('0x') ? data.slice(2) : data;
  const part = hex.slice(n * 64, n * 64 + 64);
  return part.length === 64 ? BigInt(`0x${part}`) : null;
}

/**
 * Sums Borrowed, LoanRepaid and InterestPaid logs of one loan. Logs with a data field that is too
 * short are skipped (and not counted). Unknown topics are ignored.
 */
export function sumLoanFlows(
  logs: LoanLog[],
  meta: { throughBlock: number; complete: boolean },
): LoanFlows {
  let borrowed = 0n;
  let repaid = 0n;
  let interest = 0n;
  let borrowEvents = 0;
  let repayEvents = 0;
  let interestPayments = 0;
  let last: number | null = null;
  for (const l of logs) {
    const w0 = word(l.data, 0);
    if (w0 === null) continue;
    if (l.topic0 === LOAN_EVENT_TOPICS.borrowed) {
      borrowed += w0;
      borrowEvents += 1;
    } else if (l.topic0 === LOAN_EVENT_TOPICS.repaid) {
      repaid += w0;
      repayEvents += 1;
    } else if (l.topic0 === LOAN_EVENT_TOPICS.interestPaid) {
      interest += w0;
      interestPayments += 1;
      if (last === null || l.blockTime > last) last = l.blockTime;
    }
  }
  return {
    borrowed: borrowed.toString(),
    borrowEvents,
    repaid: repaid.toString(),
    repayEvents,
    interestPaid: interest.toString(),
    interestPayments,
    lastInterestPaidAt: last,
    throughBlock: meta.throughBlock,
    complete: meta.complete,
  };
}

/* ------------------------------------------- snapshot ------------------------------------------- */

export const loanVerificationSchema = z.object({
  /** verified: Sourcify has the current implementation and its ABI fits the decoder. unknown: the lookup failed. */
  status: z.enum(['verified', 'unverified', 'unknown']),
  /** The implementation behind the proxy (EIP-1967 slot) when the check ran. */
  implementation: z.string().nullable(),
  /** Implementation contract name from Sourcify. */
  contractName: z.string().nullable(),
  /** Optional getters this implementation has (lastPaidTime, delinquencyStartTime). */
  optional: z.array(z.string()),
  checkedAt: z.string(),
});
export type LoanVerification = z.infer<typeof loanVerificationSchema>;

export const accountableLoanEntrySchema = z.object({
  /** Accountable API id; the product slug is `accountable-${id}`. */
  id: z.number().int(),
  slug: z.string(),
  name: z.string(),
  chainId: z.number().int(),
  address: z.string(),
  /** Accountable's own label for the loan implementation (OPEN_TERM...), as listed by its API. */
  implementationLabel: z.string(),
  assetSymbol: z.string(),
  assetDecimals: z.number().int(),
  verification: loanVerificationSchema,
  terms: loanTermsSchema.nullable(),
  flows: loanFlowsSchema.nullable(),
  /** Why terms are null for a verified loan (read failed). */
  error: z.string().nullable().default(null),
});
export type AccountableLoanEntry = z.infer<typeof accountableLoanEntrySchema>;

export const accountableLoansSnapshotSchema = z.object({
  version: z.literal(ACCOUNTABLE_LOANS_VERSION),
  computedAt: z.string(),
  /** The block every getter of that chain was read at (one multicall per chain). */
  chains: z.array(
    z.object({ chainId: z.number().int(), blockNumber: z.number().int(), blockTime: z.number() }),
  ),
  loans: z.array(accountableLoanEntrySchema),
});
export type AccountableLoansSnapshot = z.infer<typeof accountableLoansSnapshotSchema>;
