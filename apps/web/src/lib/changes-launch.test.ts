import { describe, expect, test } from 'bun:test';
import { launchCoverage, launchDate } from './changes-launch';

const none = {} as Parameters<typeof launchDate>[0];

describe('launchDate', () => {
  test('uses the date the source states, and names the source', () => {
    expect(launchDate({ ...none, upshift: { startDate: '2026-10-21' } } as never, null)).toEqual({
      since: Date.parse('2026-10-21T00:00:00Z'),
      basis: 'Start date, per the Upshift API',
    });
    expect(launchDate({ ...none, lagoon: { inceptionAt: 1_795_532_051 } } as never, null)).toEqual({
      since: 1_795_532_051_000,
      basis: 'Inception date, per the Lagoon API',
    });
    expect(
      launchDate({ ...none, euler: { createdAt: '2026-11-21T03:03:59.000Z' } } as never, null)
        ?.basis,
    ).toBe('Vault created, per the Euler API');
    expect(
      launchDate({ ...none, kamino: { createdAt: '2025-04-02T14:59:51.000Z' } } as never, null)
        ?.basis,
    ).toBe('Vault created, per the Kamino API');
  });

  test('Morpho creation time in seconds or milliseconds', () => {
    const s = launchDate({ ...none, morpho: { createdAt: 1_700_000_000 } } as never, null);
    const ms = launchDate({ ...none, morpho: { createdAt: 1_700_000_000_000 } } as never, null);
    expect(s?.since).toBe(1_700_000_000_000);
    expect(ms?.since).toBe(1_700_000_000_000);
  });

  test('falls back to the first mint, and to nothing rather than a guess', () => {
    expect(launchDate(none, 1_000)).toEqual({ since: 1_000, basis: 'First token mint, on-chain' });
    expect(launchDate(none, null)).toBeNull();
    expect(launchDate({ ...none, lagoon: { inceptionAt: null } } as never, null)).toBeNull();
    expect(launchDate({ ...none, upshift: { startDate: 'not a date' } } as never, null)).toBeNull();
  });
});

test('launchCoverage counts per provider', () => {
  const vaults = [{ provider: 'nest' }, { provider: 'nest' }, { provider: 'euler' }] as never[];
  expect(launchCoverage(vaults, (i) => i !== 0)).toEqual([
    { provider: 'nest', known: 1, total: 2 },
    { provider: 'euler', known: 1, total: 1 },
  ]);
});
