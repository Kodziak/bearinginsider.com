import { describe, expect, mock, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { premiumOf, type DexPrice, type RefPrice } from '@/lib/equity-price-rule';

// The section shares layout parts with the issuer page, whose module graph is server-only.
mock.module('server-only', () => ({}));
const { TokenPrice } = await import('./token-price');

// One pool from the dry run of 2026-12-15 (equity-dex-prices against live chains): TSLAx traded
// as its wrapper against USDC on X Layer.
const dex: DexPrice = {
  value: 376.4598448255231,
  at: '2026-12-15T14:51:36.000Z',
  block: 78577260,
  chainId: 196,
  pool: '0x6a58944eed3d2074e137eb4e94b302fe4af247a6',
  fee: 500,
  quoteSymbol: 'USDC',
  wrapped: true,
  traded: '0xc3fdbe3a68ee5de461d30415a8165cf9aefe1171',
  quoteBalance: 680430.463806,
};
const ref: RefPrice = {
  value: 375.5,
  at: '2026-12-15T14:45:00.000Z',
  shownAt: '2026-12-15T14:45:00.000Z',
  label: 'Backed’s quote',
};
const session = {
  period: 'market',
  at: '2026-12-15T14:40:00.000Z',
  endsAt: '2026-12-15T21:00:00.000Z',
};

const render = (p: Parameters<typeof TokenPrice>[0]['prices']) =>
  renderToStaticMarkup(<TokenPrice symbol="TSLAx" prices={p} />);

describe('TokenPrice', () => {
  test('reference, trading price, premium and the pool, each with its time', () => {
    const html = render({
      ref,
      dex,
      pools: [dex],
      premium: premiumOf(ref, dex, session, false),
      dexRead: true,
    });
    expect(html).toContain('Reference price');
    expect(html).toContain('$375.50');
    expect(html).toContain('Trading price in a pool');
    expect(html).toContain('$376.46');
    expect(html).toContain('Premium');
    expect(html).toContain('+0.26%');
    expect(html).toContain('X Layer');
    expect(html).toContain('/address/0x6a58944eed3d2074e137eb4e94b302fe4af247a6');
    expect(html).toContain('converted to one xStock');
  });

  test('closed underlying: both prices, no premium, the reason', () => {
    const closed = { ...session, period: 'closed' };
    const html = render({
      ref,
      dex,
      pools: [dex],
      premium: premiumOf(ref, dex, closed, false),
      dexRead: true,
    });
    expect(html).toContain('Not computed');
    expect(html).toContain('exchange was closed');
    expect(html).not.toContain('+0.26%');
  });

  test('reference only: says so, no trading price, no premium', () => {
    const html = render({
      ref,
      dex: null,
      pools: [],
      premium: premiumOf(ref, null, null, false),
      dexRead: true,
    });
    expect(html).toContain('Only the issuer’s reference price');
    expect(html).not.toContain('Trading price in a pool');
    expect(html).not.toContain('Premium or discount</div>');
  });

  test('pools not read yet: no claim about pools', () => {
    const html = render({
      ref,
      dex: null,
      pools: [],
      premium: premiumOf(ref, null, null, false),
      dexRead: false,
    });
    expect(html).not.toContain('passes our liquidity rule, so');
  });

  test('no price at all renders nothing', () => {
    expect(
      render({
        ref: null,
        dex: null,
        pools: [],
        premium: premiumOf(null, null, null, false),
        dexRead: false,
      }),
    ).toBe('');
  });
});
