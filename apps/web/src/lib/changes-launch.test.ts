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
    expect(
      launchDate({ ...none, wildcat: { createdAt: '2025-09-01T10:00:00.000Z' } } as never, null),
    ).toEqual({
      since: Date.parse('2025-09-01T10:00:00.000Z'),
      basis: 'Market deployed, on-chain',
    });
  });

  test('Morpho creation time in seconds or milliseconds', () => {
    const s = launchDate({ ...none, morpho: { createdAt: 1_700_000_000 } } as never, null);
    const ms = launchDate({ ...none, morpho: { createdAt: 1_700_000_000_000 } } as never, null);
    expect(s?.since).toBe(1_700_000_000_000);
    expect(ms?.since).toBe(1_700_000_000_000);
  });

  test('savings tokens and Nest vaults use the block that deployed the share token', () => {
    const susds = { chainId: 1, address: '0xa3931d71877C0E7a3148CB7Eb4463524FEc27fbD' };
    expect(launchDate({ ...none, onchain: susds } as never, null)).toEqual({
      since: Date.parse('2024-09-04T13:11:23Z'),
      basis: 'Share token deployed, on-chain',
    });
    const nest = { address: '0x593ccca4c4bf58b7526a4c164ceef4003c6388db' };
    expect(launchDate({ ...none, nest } as never, null)?.since).toBe(
      Date.parse('2025-04-03T21:28:58Z'),
    );
    expect(launchDate({ ...none, nest: { address: '0x00' } } as never, null)).toBeNull();
  });

  test('Ember vaults use the creation date in its API', () => {
    const ember = { createdAt: '2026-07-17T12:00:00.000Z' };
    expect(launchDate({ ...none, ember } as never, 1_000)).toEqual({
      since: Date.parse('2026-07-17T12:00:00Z'),
      basis: 'Vault created, per the Ember API',
    });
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
