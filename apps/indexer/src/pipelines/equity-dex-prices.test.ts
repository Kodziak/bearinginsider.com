import { describe, expect, test } from 'bun:test';
import type { EquityDexCandidate, XstocksCatalogSnapshot } from '@bearing/core';
import {
  dexTargets,
  discoveryCalls,
  parseDiscovery,
  parseReads,
  readPlan,
  xstockSupplyByAddress,
  type DexInputs,
} from './equity-dex-prices';

const TOKEN = '0x8ad3c73f833d3f9a523ab01476625f269aeb7cf0';
const WRAP = '0x1111111111111111111111111111111111111111';
const USDC_XLAYER = '0xb6ceceab302e2e4948951ee7843fc24e92933061';
const POOL = '0x2222222222222222222222222222222222222222';

const catalog: XstocksCatalogSnapshot = {
  fetchedAt: '2026-12-15T00:00:00Z',
  assets: [
    {
      symbol: 'TSLAx',
      name: 'Tesla xStock',
      isin: null,
      underlying: { symbol: 'TSLA', isin: null, currency: 'USD', exchange: null },
      halted: false,
      allowedOperations: [],
      tradingHoursMode: null,
      evm: [{ address: TOKEN, networks: ['XLayer', 'Optimism'], wrappers: [WRAP] }],
      other: {},
    },
  ],
};

const inputs = (supply: number): DexInputs => ({
  xstocks: catalog,
  xstockSupply: xstockSupplyByAddress(catalog, {
    assets: { TSLAx: { chains: { '196': [supply + 5, 5], '10': [0, 0] } } },
  }),
  issuers: [],
  issuerSupply: new Map(),
});

const ok = (result: unknown) => ({ status: 'success' as const, result });

describe('equity dex prices', () => {
  test('targets: token and wrapper where the token has supply, none where it has not', () => {
    const t = dexTargets(inputs(100));
    expect(t.get(196)?.map((x) => [x.traded, x.wrapped])).toEqual([
      [TOKEN, false],
      [WRAP, true],
    ]);
    expect(t.has(10)).toBe(false);
    expect(dexTargets(inputs(0)).size).toBe(0);
  });

  test('discovery keeps only non-zero pools, in target × quote × fee order', () => {
    const targets = dexTargets(inputs(100)).get(196)!;
    const calls = discoveryCalls(196, targets);
    expect(calls).toHaveLength(2 * 1 * 4);
    const results = calls.map((_, i) =>
      ok(i === 5 ? POOL : '0x0000000000000000000000000000000000000000'),
    );
    const found = parseDiscovery(196, targets, results);
    expect(found).toEqual([
      {
        issuer: 'xstocks',
        symbol: 'TSLAx',
        chainId: 196,
        token: TOKEN,
        traded: WRAP,
        wrapped: true,
        pool: POOL,
        fee: 500,
        quoteSymbol: 'USDC',
        quoteAddress: USDC_XLAYER,
      },
    ]);
  });

  const cand: EquityDexCandidate = {
    issuer: 'xstocks',
    symbol: 'TSLAx',
    chainId: 196,
    token: TOKEN,
    traded: WRAP,
    wrapped: true,
    pool: POOL,
    fee: 500,
    quoteSymbol: 'USDC',
    quoteAddress: USDC_XLAYER,
  };
  // sqrtPriceX96 for 400 USDC (6 dp) per wrapper (18 dp), wrapper is token0 (0x11.. < 0xb6..).
  const sqrt = BigInt(Math.round(Math.sqrt(400 * 1e-12) * 2 ** 96));

  function reads(opts: { asset?: string; liquidity?: bigint; usdc?: bigint }) {
    const plan = readPlan([cand]);
    // tokens sorted: TOKEN (0x8a), WRAP (0x11), USDC (0xb6) -> sorted order 0x11, 0x8a, 0xb6
    const dec: Record<string, number> = { [TOKEN]: 18, [WRAP]: 18, [USDC_XLAYER]: 6 };
    return {
      plan,
      res: [
        ...plan.tokens.map((t) => ok(dec[t])),
        ok(opts.asset ?? TOKEN),
        ok(WRAP),
        ok(opts.liquidity ?? 10n ** 18n),
        ok([sqrt, 0, 0, 0, 0, 0, true]),
        ok(opts.usdc ?? 50_000n * 10n ** 6n),
        ok(200n * 10n ** 18n),
      ],
    };
  }

  test('a wrapped pool price is converted to one xStock with convertToAssets', () => {
    const { plan, res } = reads({});
    const rates = new Map([[WRAP, 2n * 10n ** 18n]]);
    const { pools } = parseReads([cand], plan, res, rates);
    expect(pools).toHaveLength(1);
    expect(pools[0]!.assetsPerShare).toBe(2);
    expect(pools[0]!.price).toBeCloseTo(200, 3);
    expect(pools[0]!.quoteBalance).toBe(50_000);
  });

  test('pools under the floor, out of range, or with a wrapper of another token are dropped', () => {
    const rates = new Map([[WRAP, 10n ** 18n]]);
    const thin = reads({ usdc: 9_000n * 10n ** 6n });
    expect(parseReads([cand], thin.plan, thin.res, rates).pools).toHaveLength(0);
    const out = reads({ liquidity: 0n });
    expect(parseReads([cand], out.plan, out.res, rates).pools).toHaveLength(0);
    const other = reads({ asset: '0x3333333333333333333333333333333333333333' });
    expect(parseReads([cand], other.plan, other.res, rates).pools).toHaveLength(0);
  });
});
