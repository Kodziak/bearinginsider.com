import { describe, expect, test } from 'bun:test';
import fixture from './upshift.fixture.json';
import {
  buildUpshiftSnapshot,
  classifyUpshift,
  upshiftNetApy,
  upshiftRawSchema,
  upshiftSnapshotSchema,
  upshiftVaultSlug,
} from './upshift';

const NOW = new Date('2026-12-07T16:00:00Z');
const row = (name: string) => {
  const r = (fixture as { vault_name: string }[]).find((v) => v.vault_name.trim() === name);
  if (!r) throw new Error(name);
  return structuredClone(r) as Record<string, unknown>;
};
const snap = buildUpshiftSnapshot(fixture, 100_000, () => {}, NOW);
const by = (name: string) => snap.vaults.find((v) => v.name === name)!;

describe('upshift snapshot', () => {
  test('keeps visible active mainnet vaults and counts what it drops', () => {
    expect(upshiftSnapshotSchema.safeParse(snap).success).toBe(true);
    expect(snap.listed).toBe(fixture.length);
    expect(snap.vaults.map((v) => v.name).toSorted()).toEqual(
      [
        'Gami earnUSDC',
        'K3 Neutrl NUSD Vault',
        'Gamma Research USDC Vault',
        'Kelp Gain',
        'Sentora USD',
        'Sentora XLM',
        'Upshift Clear RWA',
      ].toSorted(),
    );
    expect(snap.leftOut['withdrawal-only'].vaults).toBe(1);
    expect(snap.leftOut.testnet.vaults).toBe(1);
    expect(snap.leftOut['not-active'].vaults).toBe(1);
    // Hidden: the Avalanche and Plasma vaults and the demo vault, whatever their chain.
    expect(snap.leftOut.hidden.vaults).toBe(3);
  });

  test('non-EVM chains get pseudo ids and keep their address case', () => {
    expect(by('Gami earnUSDC').chainId).toBe(148);
    expect(by('Gami earnUSDC').address).toMatch(/^C[A-Z0-9]+$/);
    expect(by('Gami earnUSDC').depositSymbol).toBe('USDC');
    expect(by('Gamma Research USDC Vault').chainId).toBe(501);
    expect(by('Sentora USD').address).toBe(by('Sentora USD').address.toLowerCase());
    expect(upshiftVaultSlug(1, '0xAbC')).toBe('upshift-1-0xabc');
  });

  test('a testnet Stellar vault is dropped, an unknown chain goes to otherChains', () => {
    const t = row('Sentora XLM') as { stellar_vault_metadata: { network_name: string } };
    t.stellar_vault_metadata.network_name = 'testnet';
    expect(classifyUpshift(upshiftRawSchema.parse(t))).toMatchObject({
      in: false,
      reason: 'testnet',
    });
    const o = { ...row('Sentora USD'), chain: 424242 };
    const s = buildUpshiftSnapshot([o], 100_000, () => {}, NOW);
    expect(s.otherChains).toEqual([
      { chainId: 424242, vaults: 1, tvlUsd: row('Sentora USD').tvl as number },
    ]);
  });

  test('a wrapper over another vault is not listed', () => {
    const w = { ...row('Sentora USD'), underlying_vault_address: '0xabc' };
    expect(classifyUpshift(upshiftRawSchema.parse(w))).toMatchObject({ reason: 'wrapper' });
  });

  test('strategists come only from hardcoded_strategists', () => {
    expect(by('Sentora USD').strategists).toEqual(['Sentora']);
    expect(by('Upshift Clear RWA').strategists).toEqual(['August']);
    expect(by('Kelp Gain').strategists.length).toBeLessThanOrEqual(1);
  });

  test('tvl and as-of', () => {
    expect(by('Sentora USD').tvlUsd).toBeGreaterThan(1e6);
    expect(by('Sentora USD').asOf).toMatch(/^2026-12-0\dT/);
  });
});

describe('upshift net APY', () => {
  const apy = (o: object) => upshiftNetApy(o as never, NOW.getTime());

  test('uses the stated window and the compounded twin', () => {
    const r = apy({
      default_apy_horizon: 7,
      historical_apy: { '1': 0.1, '7': 0.05, '30': 0.04 },
      historical_compound_apy: { '1': 0.11, '7': 0.052, '30': 0.041 },
    });
    expect(r).toMatchObject({ apy: 0.052, windowDays: 7, basis: 'compound', windowStated: true });
  });

  test('falls back to 30 days, and says the window was not stated', () => {
    const r = apy({ historical_apy: { '1': 0, '7': 0.05, '30': 0.04 } });
    expect(r).toMatchObject({ apy: 0.04, windowDays: 30, basis: 'simple', windowStated: false });
  });

  test('all-zero windows are no measurement, not 0%', () => {
    expect(apy({ historical_apy: { '1': 0, '7': 0, '30': 0 } }).apy).toBeNull();
    expect(by('K3 Neutrl NUSD Vault').netApy).toBeNull();
  });

  test('a vault younger than the window has no APY', () => {
    const r = apy({
      default_apy_horizon: 30,
      start_datetime: '2026-12-01T00:00:00',
      historical_apy: { '1': 0.1, '7': 0.1, '30': 0.1 },
    });
    expect(r.apy).toBeNull();
  });

  test('a negative APY stays negative', () => {
    expect(apy({ historical_apy: { '30': -0.02 } }).apy).toBe(-0.02);
  });

  test('campaign APY counts only on top-up vaults, as a percent', () => {
    expect(by('Gami earnUSDC').campaignTopUpApy).toBeCloseTo(0.0668, 3);
    expect(by('Sentora USD').campaignTopUpApy).toBeNull();
  });
});
