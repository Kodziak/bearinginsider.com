import { expect, test } from 'bun:test';
import { LOAN_STRUCT_FIELDS } from '@bearing/core';
import { readLoan, type Verified } from './accountable-loans';

const target = {
  id: 1,
  name: 'x',
  chainId: 143,
  address: '0x8dCE15fc6a98484C995Fc702cBfBdA14A30454af',
  implementationLabel: 'OPEN_TERM',
  assetSymbol: 'AUSD',
  assetDecimals: 6,
};
const struct = Object.fromEntries(LOAN_STRUCT_FIELDS.map((f) => [f, 0n]));
const ok = (result: unknown) => ({ status: 'success' as const, result });
const A = '0x0000000000000000000000000000000000000001';

test('readLoan maps multicall answers in call order, optional getters last', () => {
  const v: Verified = { target, optional: ['lastPaidTime'] };
  const t = readLoan(v, [
    ok({ ...struct, interestRate: 67500n, interestInterval: 2592000n }),
    ok(A),
    ok(3),
    ok(false),
    ok(A),
    ok(A),
    ok(1788453322n),
  ]);
  expect(t.interestRate).toBe(0.0675);
  expect(t.loanState).toBe(3);
  expect(t.lastPaidTime).toBe(1788453322);
});

test('readLoan throws when a getter failed', () => {
  const v: Verified = { target, optional: [] };
  expect(() =>
    readLoan(v, [ok(struct), { status: 'failure' }, ok(3), ok(false), ok(A), ok(A)]),
  ).toThrow('borrower() failed');
});
