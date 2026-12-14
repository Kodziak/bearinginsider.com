import { describe, expect, test } from 'bun:test';
import { equityDailyRows, parseSupplyResults, supplyTargets } from './equity-issuers';

const tok = (address: string, chainId: number, decimals: number) => ({
  id: address,
  symbol: 'T',
  name: 'T',
  ticker: null,
  isin: null,
  tokenIsin: null,
  kind: null,
  active: true,
  deployments: [{ chainId, address, decimals }],
  multiplier: null,
  price: null,
  issuerSupply: null,
  firstMintAt: null,
  logoUrl: null,
  halted: false,
});

describe('equity supply', () => {
  test('targets dedupe per issuer and keep the same address for two issuers', () => {
    const a = '0x00000000000000000000000000000000000000aa';
    const m = supplyTargets([
      { issuer: 'ondo', tokens: [tok(a, 1, 18), tok(a, 1, 18)], multiplier: false },
      { issuer: 'coinbase', tokens: [tok(a, 1, 8)], multiplier: true },
    ]);
    expect(m.get(1)!.map((t) => t.issuer)).toEqual(['ondo', 'coinbase']);
  });

  test('decimals per token, multiplier optional, failed multiplier keeps the supply', () => {
    const targets = [
      {
        issuer: 'coinbase',
        chainId: 8453,
        address: '0xb2' as const,
        decimals: 8,
        multiplier: true,
      },
      { issuer: 'ondo', chainId: 1, address: '0xaa' as const, decimals: 18, multiplier: false },
      { issuer: 'ondo', chainId: 1, address: '0xbb' as const, decimals: 18, multiplier: false },
    ];
    const { reads, failed } = parseSupplyResults(targets, [
      { status: 'success', result: 163_000_000_000n },
      { status: 'failure' },
      { status: 'success', result: 2n * 10n ** 18n },
      { status: 'failure' },
    ]);
    expect(reads.get('coinbase')!.get('8453:0xb2')).toEqual([1630, null]);
    expect(reads.get('ondo')!.get('1:0xaa')).toEqual([2, null]);
    expect(failed).toBe(1);
    const rows = equityDailyRows({
      fetchedAt: '2026-12-08T00:00:00Z',
      chains: { '8453': { block: 5, blockTime: '2026-12-08T10:00:00Z' } },
      failed: [],
      issuers: { coinbase: { '8453:0xb2': [1630, 1.5] } },
    });
    expect(rows[0]).toMatchObject({
      issuer: 'coinbase',
      chainId: 8453,
      address: '0xb2',
      day: '2026-12-08',
      totalSupply: 1630,
      multiplier: 1.5,
    });
  });
});
