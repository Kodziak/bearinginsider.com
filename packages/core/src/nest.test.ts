import { describe, expect, test } from 'bun:test';
import {
  nestChains,
  nestClosedDays,
  nestHeldSlugs,
  nestHeldUsd,
  nestSeries,
  PLUME_CHAIN_ID,
} from './nest';

describe('nestChains', () => {
  test('Plume first, known keys mapped, unknown keys dropped, Solana from the mint', () => {
    expect(
      nestChains({
        chain: { arc: {}, mainnet: {}, plume: {}, someday: {} },
        solana: { mintAddress: 'abc' },
      }),
    ).toEqual([PLUME_CHAIN_ID, 5042, 1, 501]);
  });
});

describe('nestSeries', () => {
  test('seconds to ms, oldest first, drops empty and non-positive, last value per day wins', () => {
    expect(
      nestSeries(
        [
          { day: 200, price: 1.2 },
          { day: 100, price: 1.1 },
          { day: 300, price: null },
          { day: 400, price: 0 },
          { day: 200, price: 1.25 },
        ],
        'price',
      ),
    ).toEqual([
      [100_000, 1.1],
      [200_000, 1.25],
    ]);
  });
});

describe('held Nest vaults', () => {
  test('only listed slugs, summed across chains', () => {
    const listed = new Set(['nest-opal-vault', 'nest-treasury-vault']);
    expect(
      nestHeldSlugs(
        { targetComposition: [{ slug: 'nest-opal-vault' }, { slug: 'other' }, { slug: null }] },
        listed,
      ),
    ).toEqual(['nest-opal-vault']);
    expect(
      nestHeldUsd(
        {
          data: {
            positions: {
              yieldAssets: [
                {
                  slug: 'nest-opal-vault',
                  tokens: [{ position: { value: 5 } }, { position: { value: 3 } }],
                },
                { slug: 'outside', tokens: [{ position: { value: 9 } }] },
              ],
            },
          },
        },
        new Set(['nest-opal-vault']),
      ),
    ).toEqual([{ slug: 'nest-opal-vault', usd: 8 }]);
  });

  test('nestClosedDays drops the still-open day of the read', () => {
    const d = 86_400_000;
    const t0 = Date.UTC(2026, 11, 10);
    const h: [number, number][] = [
      [t0, 1.141258],
      [t0 + d, 1.141257],
    ];
    expect(nestClosedDays(h, '2026-12-11T16:24:41.031Z')).toEqual([[t0, 1.141258]]);
    expect(nestClosedDays(h, '2026-12-12T00:10:00.000Z')).toEqual(h);
    expect(nestClosedDays(h, 'nope')).toEqual(h);
  });
});
