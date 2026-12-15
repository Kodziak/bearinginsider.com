import { describe, expect, test } from 'bun:test';
import {
  coinbaseTokens,
  issuerTokenSlug,
  ondoTokens,
  passesDexFloor,
  robinhoodTokens,
  v3Price,
  type EquityIssuerId,
} from './equity-issuers';

describe('equity issuers', () => {
  test('robinhood: name, decimals, mid price per token, lower-cased address', () => {
    const [t] = robinhoodTokens(
      {
        assets: [
          {
            id: 'a1',
            tokenSymbol: 'CRM',
            tokenName: 'Salesforce • Robinhood Token',
            deployments: [
              { contractAddress: '0xD95B44124e475743a7589e68F3D74008A5536D44', chainId: 4663 },
            ],
            currentMultiplier: '1.0011',
            status: 'ASSET_STATUS_ACTIVE',
            tokenDecimals: 18,
            isin: 'US79466L3024',
          },
        ],
      },
      {
        quotes: [
          {
            tokenSymbol: 'CRM',
            deployments: [
              { contractAddress: '0xd95b44124e475743a7589e68f3d74008a5536d44', chainId: 4663 },
            ],
            tokenBid: '100',
            tokenAsk: '102',
            isTradingHalt: false,
            generatedAt: '2026-12-08T16:00:00Z',
          },
        ],
      },
    );
    expect(t!.name).toBe('Salesforce');
    expect(t!.deployments[0]!.address).toBe('0xd95b44124e475743a7589e68f3d74008a5536d44');
    expect(t!.price).toEqual({ value: 101, at: '2026-12-08T16:00:00Z', kind: 'mid' });
    expect(t!.multiplier).toBeCloseTo(1.0011);
  });

  test('coinbase: 8 decimals, adgm isin kept apart, nav only when positive', () => {
    const [t] = coinbaseTokens([
      {
        contract_address: '0xb200000000000000000000000D3176ee4af1102d',
        symbol: 'RKTc',
        name: 'Rocket Companies, Inc.',
        decimals: 8,
        total_supply: 1630,
        isin: 'US77311W1018',
        adgm_isin: 'AE000A4AXJY9',
        multiplier: 1,
        nav_price: 0,
      },
    ]);
    expect(t!.ticker).toBe('RKT');
    expect(t!.isin).toBe('US77311W1018');
    expect(t!.tokenIsin).toBe('AE000A4AXJY9');
    expect(t!.deployments[0]).toEqual({
      chainId: 8453,
      address: '0xb200000000000000000000000d3176ee4af1102d',
      decimals: 8,
    });
    expect(t!.price).toBeNull();
  });

  test('ondo: stocks and ETFs only, every one with an ISIN and an Ethereum and BNB address', () => {
    const tokens = ondoTokens();
    expect(tokens.length).toBe(474);
    for (const t of tokens) {
      expect(t.isin).toBeTruthy();
      const chains = t.deployments.map((d) => d.chainId);
      expect(chains).toContain(1);
      expect(chains).toContain(56);
      for (const d of t.deployments) expect(d.address).toMatch(/^0x[0-9a-f]{40}$/);
    }
  });

  test('slugs never collide with each other or with an xStocks-style slug', () => {
    const slugs = new Map<string, EquityIssuerId>();
    const add = (issuer: EquityIssuerId, symbol: string) => {
      const s = issuerTokenSlug(issuer, symbol);
      expect(slugs.has(s)).toBe(false);
      slugs.set(s, issuer);
    };
    for (const t of ondoTokens()) add('ondo', t.symbol);
    add('robinhood', 'TSLA');
    add('coinbase', 'TSLAc');
    for (const s of slugs.keys()) expect(s.endsWith('x')).toBe(false);
  });
});

describe('dex price helpers', () => {
  test('v3Price: decimals and direction', () => {
    // 400 USDC (6 dp) per token (18 dp), token is token0.
    const sqrt = BigInt(Math.round(Math.sqrt(400 * 1e-12) * 2 ** 96));
    expect(v3Price(sqrt, 18, 6, true)).toBeCloseTo(400, 6);
    // Same pool seen from USDC as base: 1/400 token per USDC.
    expect(v3Price(sqrt, 18, 6, false)).toBeCloseTo(1 / 400, 9);
    expect(v3Price(0n, 18, 6, true)).toBeNull();
  });

  test('passesDexFloor: in range and both sides at least $10,000', () => {
    const base = { liquidity: 1n, price: 100, quoteBalance: 10_000, tokenBalance: 100 };
    expect(passesDexFloor(base)).toBe(true);
    expect(passesDexFloor({ ...base, liquidity: 0n })).toBe(false);
    expect(passesDexFloor({ ...base, quoteBalance: 9_999 })).toBe(false);
    expect(passesDexFloor({ ...base, tokenBalance: 99 })).toBe(false);
  });
});
