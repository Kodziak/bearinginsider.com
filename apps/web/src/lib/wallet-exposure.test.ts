import { describe, expect, test } from 'bun:test';
import {
  exposure,
  lookThrough,
  NO_CURATOR,
  REST_LABEL,
  type ExposureInput,
} from './wallet-exposure';

const labels = {
  category: (c: string) => c,
  chain: (id: number) => `chain ${id}`,
  provider: (p: string) => p,
};

const pos = (o: Partial<ExposureInput> & { key: string }): ExposureInput => ({
  usd: 100,
  category: 'lending',
  denomination: 'USD',
  chainId: 1,
  provider: 'morpho',
  curator: null,
  name: o.key,
  href: `/vaults/${o.key}`,
  underlying: [],
  ...o,
});

const sum = (rows: { usd: number }[]) => rows.reduce((s, r) => s + r.usd, 0);

describe('wallet exposure', () => {
  const positions = [
    pos({
      key: 'a',
      usd: 600,
      curator: 'Gauntlet',
      underlying: [
        { key: 'm1', label: 'mF-ONE / USDC', href: '/markets/1-0x1', fraction: 0.5 },
        { key: 'm2', label: 'wstETH / USDC', href: '/markets/1-0x2', fraction: 0.3 },
      ],
    }),
    pos({ key: 'b', usd: 300, provider: 'midas', category: 'tbill', chainId: 42161 }),
    pos({ key: 'c', usd: 100, denomination: 'BTC', curator: 'Gauntlet' }),
    pos({ key: 'd', usd: null }),
  ];
  const e = exposure(positions, labels);

  test('every breakdown sums to the priced total; unpriced positions are counted apart', () => {
    expect(e.total).toBe(1000);
    expect(e.unpriced).toBe(1);
    for (const rows of Object.values(e.by)) {
      expect(sum(rows)).toBeCloseTo(1000, 9);
      expect(rows.reduce((s, r) => s + r.share, 0)).toBeCloseTo(1, 9);
    }
  });

  test('a null curator has its own row instead of dropping out', () => {
    const none = e.by.curator.find((r) => r.label === NO_CURATOR);
    expect(none?.usd).toBe(300);
    expect(e.by.curator[0]).toMatchObject({ label: 'Gauntlet', usd: 700 });
  });

  test('look-through keeps the remainder with the product', () => {
    const rows = lookThrough({ ...positions[0]!, usd: 600 });
    expect(rows.map((r) => r.usd)).toEqual([300, 180, 120]);
    expect(rows[2]!.label).toBe(REST_LABEL('a'));
    expect(e.by.underlying.find((r) => r.key === 'product:/vaults/b')?.label).toBe('b');
  });

  test('a product held directly and through another vault is one row', () => {
    const x = exposure(
      [
        pos({
          key: 'f',
          usd: 100,
          underlying: [{ key: 'product:/vaults/p', label: 'p', href: '/vaults/p', fraction: 0.2 }],
        }),
        pos({ key: 'p', usd: 50 }),
      ],
      labels,
    );
    expect(x.by.underlying.find((r) => r.key === 'product:/vaults/p')?.usd).toBe(70);
  });

  test('fractions over 1 are scaled down so the parts never exceed the position', () => {
    const rows = lookThrough({
      ...pos({ key: 'x' }),
      usd: 100,
      underlying: [
        { key: 'p', label: 'p', href: null, fraction: 0.8 },
        { key: 'q', label: 'q', href: null, fraction: 0.4 },
      ],
    });
    expect(sum(rows)).toBeCloseTo(100, 9);
    expect(rows).toHaveLength(2);
  });

  test('nothing priced gives empty breakdowns, not NaN shares', () => {
    const none = exposure([pos({ key: 'z', usd: null })], labels);
    expect(none.total).toBe(0);
    expect(none.by.category).toEqual([]);
  });
});
