import { expect, test } from 'bun:test';
import {
  LOAN_EVENT_TOPICS,
  LOAN_STRUCT_FIELDS,
  accountableLoansSnapshotSchema,
  decodeLoanTerms,
  matchLoanAbi,
  sumLoanFlows,
} from './accountable-loans';

const fn = (name: string, outputs: unknown[] = [{ type: 'address', name: '' }]) => ({
  type: 'function',
  name,
  stateMutability: 'view',
  inputs: [],
  outputs,
});
const structOut = [
  { type: 'tuple', name: '', components: LOAN_STRUCT_FIELDS.map((name) => ({ name })) },
];
const abi = (extra: unknown[] = []) => [
  fn('loan', structOut),
  fn('borrower'),
  fn('loanState'),
  fn('paused'),
  fn('asset'),
  fn('vault'),
  { type: 'event', name: 'Borrowed' },
  { type: 'event', name: 'LoanRepaid' },
  { type: 'event', name: 'InterestPaid' },
  ...extra,
];

test('matchLoanAbi accepts the verified shape and lists optional getters', () => {
  expect(matchLoanAbi(abi())).toEqual({ optional: [] });
  expect(matchLoanAbi(abi([fn('lastPaidTime')]))).toEqual({ optional: ['lastPaidTime'] });
});

test('matchLoanAbi rejects a missing getter, a changed struct or missing events', () => {
  expect(
    matchLoanAbi(abi().filter((i) => (i as { name?: string }).name !== 'borrower')),
  ).toBeNull();
  const changed = abi();
  (changed[0] as { outputs: { components: { name: string }[] }[] }).outputs[0]!.components[8] = {
    name: 'rate',
  };
  expect(matchLoanAbi(changed)).toBeNull();
  expect(matchLoanAbi(abi().filter((i) => (i as { type: string }).type !== 'event'))).toBeNull();
  expect(matchLoanAbi('nope')).toBeNull();
});

// Values read from RWA Backed Lending (Monad, 0x8dCE...54af) at block 128295940.
const rwa = {
  minDeposit: 100000000000n,
  minRedeem: 90000000000n,
  maxCapacity: 200000000000000n,
  minCapacity: 0n,
  reserveThreshold: 0n,
  outstandingPrincipal: 100867309956010n,
  outstandingInterest: 0n,
  drawableFunds: 0n,
  interestRate: 67500n,
  lateInterestPenalty: 0n,
  claimableInterest: 0n,
  interestInterval: 2592000n,
  startTime: 1770392626n,
  termsSetTime: 1770392430n,
  termsUpdateTime: 1781354857n,
  duration: 0n,
  depositPeriod: 432000n,
  acceptGracePeriod: 172800n,
  withdrawalPeriod: 0n,
  lateInterestGracePeriod: 3024000n,
};
const raw = {
  loan: rwa,
  borrower: '0xB83986E9F33a6De4624B18DA69cb474F6f94fc7C',
  loanState: 3,
  paused: false,
  asset: '0x00000000eFE302BEAA2b3e6e1b18d08D69a9012a',
  vault: '0x8d3F9f9Eb2f5E8B48EFBB4074440D1E2A34Bc365',
  lastPaidTime: 1788453322n,
  delinquencyStartTime: 0n,
};

test('decodeLoanTerms: rate is a ratio, zero times are null, no maturity without a duration', () => {
  const t = decodeLoanTerms(raw);
  expect(t.interestRate).toBe(0.0675);
  expect(t.interestIntervalSeconds).toBe(2_592_000);
  expect(t.durationSeconds).toBe(0);
  expect(t.maturityAt).toBeNull();
  expect(t.outstandingPrincipal).toBe('100867309956010');
  expect(t.lastPaidTime).toBe(1788453322);
  expect(t.delinquencyStartTime).toBeNull();
  expect(t.withdrawalPeriodSeconds).toBe(0);
});

test('decodeLoanTerms: maturity is start plus duration, missing optional getters are null', () => {
  const t = decodeLoanTerms({
    ...raw,
    loan: { ...rwa, duration: 31_104_000n },
    lastPaidTime: undefined,
    delinquencyStartTime: undefined,
  });
  expect(t.maturityAt).toBe(1770392626 + 31_104_000);
  expect(t.lastPaidTime).toBeNull();
});

test('decodeLoanTerms throws on a struct without the expected field', () => {
  const { interestRate: _omit, ...rest } = rwa;
  expect(() => decodeLoanTerms({ ...raw, loan: rest })).toThrow();
});

const w = (n: bigint) => n.toString(16).padStart(64, '0');

test('sumLoanFlows adds the three event kinds and ignores others and short data', () => {
  const f = sumLoanFlows(
    [
      { topic0: LOAN_EVENT_TOPICS.borrowed, data: `0x${w(1000n)}`, blockTime: 10 },
      { topic0: LOAN_EVENT_TOPICS.borrowed, data: `0x${w(500n)}`, blockTime: 11 },
      { topic0: LOAN_EVENT_TOPICS.repaid, data: `0x${w(300n)}`, blockTime: 12 },
      {
        topic0: LOAN_EVENT_TOPICS.interestPaid,
        data: `0x${w(40n)}${w(1n)}${w(2n)}${w(3n)}${w(4n)}${w(5n)}`,
        blockTime: 20,
      },
      { topic0: LOAN_EVENT_TOPICS.interestPaid, data: `0x${w(60n)}`, blockTime: 15 },
      { topic0: LOAN_EVENT_TOPICS.repaid, data: '0x12', blockTime: 13 },
      { topic0: '0xdead', data: `0x${w(9n)}`, blockTime: 14 },
    ],
    { throughBlock: 99, complete: true },
  );
  expect(f).toEqual({
    borrowed: '1500',
    borrowEvents: 2,
    repaid: '300',
    repayEvents: 1,
    interestPaid: '100',
    interestPayments: 2,
    lastInterestPaidAt: 20,
    throughBlock: 99,
    complete: true,
  });
});

test('snapshot schema accepts a loan without terms (unverified)', () => {
  const s = accountableLoansSnapshotSchema.parse({
    version: 1,
    computedAt: '2026-12-06T00:00:00Z',
    chains: [{ chainId: 143, blockNumber: 1, blockTime: 1 }],
    loans: [
      {
        id: 1,
        slug: 'accountable-1',
        name: 'x',
        chainId: 143,
        address: '0x1',
        implementationLabel: 'LOOPING',
        assetSymbol: 'USDC',
        assetDecimals: 6,
        verification: {
          status: 'unverified',
          implementation: null,
          contractName: null,
          optional: [],
          checkedAt: '2026-12-06T00:00:00Z',
        },
        terms: null,
        flows: null,
      },
    ],
  });
  expect(s.loans[0]!.terms).toBeNull();
  expect(s.loans[0]!.error).toBeNull();
});
