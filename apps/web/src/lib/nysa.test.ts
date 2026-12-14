import { expect, test } from 'bun:test';
import { NYSA_PRIME, parseNysa } from './nysa';

const vault = {
  address: NYSA_PRIME,
  tokenId: 'svm-usdc',
  available: 0,
  invested: 100,
  bufferTarget: 5,
  borrowed: 80,
} as const;
const payload = { localFork: false, blockTime: 1700000000, vaults: { 'rwa-prime': vault } };
const now = payload.blockTime * 1000;

test('Nysa keeps USDC units and uses Solana block time', () => {
  expect(parseNysa(payload, now)).toEqual({ ...vault, asOf: now });
});

test('Nysa rejects forks, stale or future blocks and unrelated vaults', () => {
  expect(parseNysa({ ...payload, localFork: true }, now)).toBeNull();
  expect(parseNysa(payload, now + 901000)).toBeNull();
  expect(parseNysa(payload, now - 61000)).toBeNull();
  for (const change of [{ address: 'other' }, { tokenId: 'sol' }, { borrowed: -1 }]) {
    const vaults = { 'rwa-prime': { ...vault, ...change } };
    expect(parseNysa({ ...payload, vaults }, now)).toBeNull();
  }
});
