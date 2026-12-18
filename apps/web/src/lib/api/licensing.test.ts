import { describe, expect, mock, test } from 'bun:test';
import { withPolicy } from '@bearing/core/api';
import type { VaultSummary } from '@/lib/data';
import { apySourceKey, gateSummary, incentiveSourceKey, priceSourceKey, tagsOf } from './licensing';
import { vaultRow } from './vaults';

const base = {
  slug: 's',
  name: 'N',
  curator: 'C',
  category: 'lending',
  chains: [1],
  denomination: 'USD',
  tvlUsd: 1_000_000,
  netApy: 0.05,
  capacityUsed: 0.4,
  spark: [1, 2],
  netFlows30dUsd: null,
  coverage: { progress: 1, complete: true },
  yield: {
    base: 0.05,
    total: 0.07,
    incentivesTracked: true,
    basis: 'b',
    incentives: [{ name: 'Merkl rewards', form: 'token', apy: 0.02, inTotal: true }],
  },
} as unknown as VaultSummary;

const upshift = {
  ...base,
  provider: 'upshift',
  apySource: 'upshift-api',
  dataSource: 'upshift-api',
} as VaultSummary;
const midas = {
  ...base,
  provider: 'midas',
  apySource: 'nav-30d',
  dataSource: 'on-chain',
} as VaultSummary;
test('a savings token priced by CoinGecko has its USD TVL withheld, one priced by Chainlink does not', () => {
  const token = (source: string) =>
    ({
      ...base,
      provider: 'maple',
      apySource: 'share-price-30d',
      onchain: { assetUsd: { price: 1, at: '2026-12-15T00:00:00Z', source } },
    }) as unknown as VaultSummary;
  const g = gateSummary(token('CoinGecko USDG/USD'));
  expect(g.tvlUsd).toBeNull();
  expect(g.netApy).toBe(0.05);
  expect(gateSummary(token('Chainlink USDC / USD (Ethereum)')).tvlUsd).toBe(1_000_000);
});
const morphoApi = {
  ...base,
  provider: 'morpho',
  apySource: 'morpho-api',
  dataSource: 'morpho-api',
  morpho: {},
} as unknown as VaultSummary;
const morphoChain = {
  ...base,
  provider: 'morpho',
  apySource: 'morpho-api',
  dataSource: 'on-chain',
  morpho: { onchainAt: '2026-12-08T00:00:00Z' },
} as unknown as VaultSummary;

describe('Euler', () => {
  const euler = (facts: Record<string, unknown>) =>
    ({
      ...base,
      provider: 'euler',
      apySource: facts.onchainAt ? 'euler-onchain' : 'euler-api',
      dataSource: facts.onchainAt ? 'on-chain' : 'euler-api',
      euler: facts,
    }) as unknown as VaultSummary;
  const at = '2026-12-18T15:00:00.000Z';

  test('an on-chain row keeps TVL, APY and capacity; rewards stay Euler API and are withheld', () => {
    const g = gateSummary(
      euler({
        onchainAt: at,
        assetUsd: { price: 1, at, source: 'Euler oracle router 0x83b3…7136, USDC/USD' },
      }),
    );
    expect(g.tvlUsd).toBe(1_000_000);
    expect(g.netApy).toBe(0.05);
    expect(g.capacityUsed).toBe(0.4);
    expect(g.yield?.base).toBe(0.05);
    expect(g.yield?.incentives).toEqual([]);
    expect(tagsOf(g).withheld).toEqual(expect.arrayContaining(['incentives', 'totalApy']));
    expect(tagsOf(g).withheld).not.toContain('tvlUsd');
    expect(tagsOf(g).gated).toEqual(['euler-api']);
  });

  test('a CoinGecko fallback price withholds the USD TVL only', () => {
    const g = gateSummary(
      euler({
        onchainAt: at,
        assetUsd: { price: 1, at, source: "CoinGecko AUSD/USD (the vault's oracle gave no quote)" },
      }),
    );
    expect(g.tvlUsd).toBeNull();
    expect(g.netApy).toBe(0.05);
  });

  test('a row with the API figures (no on-chain read) is withheld as before', () => {
    const g = gateSummary(euler({}));
    expect(g.tvlUsd).toBeNull();
    expect(g.netApy).toBeNull();
    expect(g.capacityUsed).toBeNull();
  });
});

describe('gateSummary', () => {
  test('an Upshift row keeps its identity and loses every API figure', () => {
    const g = gateSummary(upshift);
    expect(g.name).toBe('N');
    expect(g.tvlUsd).toBeNull();
    expect(g.netApy).toBeNull();
    expect(g.apySource).toBeNull();
    expect(g.capacityUsed).toBeNull();
    expect(g.yield?.incentives).toEqual([]);
    expect(tagsOf(g).withheld).toEqual(
      expect.arrayContaining(['tvlUsd', 'netApy', 'baseApy', 'incentives', 'totalApy']),
    );
    expect(tagsOf(g).gated).toEqual(['upshift-api']);
    expect(upshift.tvlUsd).toBe(1_000_000); // the website's data is untouched
  });

  test('an Upshift or Ember row read on-chain is public field by field', () => {
    const chain = {
      ...upshift,
      apySource: 'share-price-30d',
      dataSource: 'on-chain',
      capacityUsed: null,
      yield: { ...base.yield!, incentives: [] },
      fieldSources: { tvl: ['on-chain'], price: 'on-chain' },
    } as VaultSummary;
    const g = gateSummary(chain);
    expect(g.tvlUsd).toBe(1_000_000);
    expect(g.netApy).toBe(0.05);
    // The rewards Upshift lists (and so the total) stay the API's.
    expect(tagsOf(g).withheld.toSorted()).toEqual(['incentivesRate', 'totalApy']);
    // TVL priced by CoinGecko is withheld; the APY from the share price stays.
    const cg = gateSummary({
      ...chain,
      fieldSources: { tvl: ['on-chain', 'coingecko'], price: 'on-chain' },
    } as VaultSummary);
    expect(cg.tvlUsd).toBeNull();
    expect(cg.netApy).toBe(0.05);
    // On-chain APY with the API's TVL (an asset with no USD price): only the TVL is withheld.
    const mixed = gateSummary({
      ...chain,
      fieldSources: { tvl: ['upshift-api'], price: 'on-chain' },
    } as VaultSummary);
    expect(mixed.tvlUsd).toBeNull();
    expect(mixed.netApy).toBe(0.05);
    // Ember: what the capital report says is held in other Ember vaults stays Ember's.
    const ember = vaultRow(
      gateSummary({
        ...chain,
        provider: 'ember',
        tvlHeldInListedUsd: 1000,
        fieldSources: {
          tvl: ['on-chain'],
          price: 'on-chain',
          capacity: 'on-chain',
          held: 'ember-api',
        },
      } as VaultSummary),
    );
    expect(ember.tvlUsd).toBe(1_000_000);
    expect(ember.tvlHeldInListedUsd).toBeNull();
    expect(ember.withheld).toContain('tvlHeldInListedUsd');
    expect(ember.withheld).not.toContain('tvlUsd');
  });

  test('flipping the source restores the figures', () => {
    const g = gateSummary(upshift, withPolicy({ 'upshift-api': true }));
    expect(g.tvlUsd).toBe(1_000_000);
    expect(g.netApy).toBe(0.05);
    expect(tagsOf(g).withheld).toEqual([]);
  });

  test('a Midas row is on-chain: nothing is withheld, Merkl incentives are tagged', () => {
    const g = gateSummary(midas);
    expect(g.tvlUsd).toBe(1_000_000);
    expect(tagsOf(g).withheld).toEqual([]);
    expect(tagsOf(g).sources).toContainEqual({ field: 'incentives', source: 'merkl' });
  });

  test('Morpho: the price series stays the Read API while it holds days up to 4 Dec 2026', () => {
    const at = (iso: string) =>
      ({
        ...morphoChain,
        morpho: { onchainAt: '2026-12-18T00:00:00Z', createdAt: Date.parse(iso) / 1000 },
      }) as unknown as VaultSummary;
    expect(priceSourceKey(at('2025-06-01T00:00:00Z'))).toBe('morpho-api');
    expect(priceSourceKey(at('2026-12-04T12:00:00Z'))).toBe('morpho-api');
    expect(priceSourceKey(at('2026-12-05T00:00:00Z'))).toBe('on-chain');
    expect(priceSourceKey(morphoChain)).toBe('morpho-api'); // no creation time
    expect(priceSourceKey(morphoApi)).toBe('morpho-api');
  });

  test('Morpho: APY is on-chain on an overlay row and an API figure otherwise', () => {
    expect(apySourceKey(morphoChain)).toBe('on-chain');
    expect(apySourceKey(morphoApi)).toBe('morpho-api');
    const a = gateSummary(morphoApi);
    expect(a.netApy).toBeNull();
    expect(a.yield?.incentives).toHaveLength(1); // Merkl stays
    const c = gateSummary(morphoChain);
    expect(c.netApy).toBe(0.05);
    expect(c.tvlUsd).toBeNull(); // the USD price is Morpho's
    expect(tagsOf(c).withheld).toContain('tvlUsd');
    // An asset priced from Chainlink makes the on-chain TVL servable.
    const priced = {
      ...morphoChain,
      morpho: { onchainAt: '2026-12-18T00:00:00Z', asset: { priceSource: 'Chainlink USDC/USD' } },
    } as unknown as VaultSummary;
    expect(gateSummary(priced).tvlUsd).toBe(morphoChain.tvlUsd);
  });

  test('the newer fields follow the same sources: withheld on a gated row, kept on-chain', () => {
    const extra = {
      apyWindows: { d1: 0.05, d7: 0.05, d30: 0.05 },
      tvlHeldInListedUsd: 1000,
      belowHigh: { pct: 0.02, highAt: '2026-11-01', high: 1, latest: 0.98 },
      apyOutlier: true,
    };
    for (const provider of ['upshift', 'euler', 'lagoon', 'accountable'] as const) {
      const v = { ...upshift, ...extra, provider, apySource: `${provider}-api` } as VaultSummary;
      const g = gateSummary(v);
      const row = vaultRow(g);
      expect(row.apyWindows).toBeNull();
      expect(row.tvlHeldInListedUsd).toBeNull();
      expect(row.apyOutlier).toBeNull();
      expect(row.withheld).toEqual(
        expect.arrayContaining(['apyWindows', 'tvlHeldInListedUsd', 'apyOutlier']),
      );
      // Accountable's share-price series is rebuilt on-chain by our indexer, and Euler's is read
      // on-chain into vault_tvl_daily, so their 90-day high is ours.
      if (provider === 'accountable' || provider === 'euler') expect(row.belowHigh).not.toBeNull();
      else expect(row.belowHigh).toBeNull();
    }
    const m = vaultRow(gateSummary({ ...midas, ...extra } as VaultSummary));
    expect(m.apyWindows?.d30).toBe(0.05);
    expect(m.tvlHeldInListedUsd).toBe(1000);
    expect(m.belowHigh).toEqual({ pct: 0.02, highAt: '2026-11-01' });
    expect(m.apyOutlier).toBe(true);
    expect(m.withheld).toEqual([]);
  });

  test('Lagoon with contract reads: figures public, its listed incentives and Lagoon-priced TVL withheld', () => {
    const lagoon = (priceSource: string, incentives = base.yield!.incentives) =>
      ({
        ...base,
        provider: 'lagoon',
        apySource: 'share-price-30d',
        dataSource: 'on-chain',
        apyWindows: { d1: null, d7: 0.04, d30: 0.05 },
        yield: { ...base.yield!, incentives },
        lagoon: { onchain: { priceSource } },
      }) as unknown as VaultSummary;
    const chain = vaultRow(gateSummary(lagoon('Chainlink USDC/USD on Ethereum')));
    expect(chain.netApy).toBe(0.05);
    expect(chain.tvlUsd).toBe(1_000_000);
    expect(chain.apyWindows?.d30).toBe(0.05);
    expect(chain.incentives).toEqual([]);
    expect(chain.withheld).toEqual(expect.arrayContaining(['incentives', 'totalApy']));
    expect(chain.withheld).not.toContain('netApy');
    // No incentives listed: the total is the on-chain base, nothing withheld.
    const none = vaultRow(gateSummary(lagoon('Chainlink USDC/USD on Ethereum', [])));
    expect(none.withheld).toEqual([]);
    expect(gateSummary(lagoon('Lagoon API')).tvlUsd).toBeNull();
    expect(gateSummary(lagoon('CoinGecko USDT0/USD')).tvlUsd).toBeNull();
  });

  test('Accountable with share-contract reads: TVL and APY public, capacity and listed incentives withheld', () => {
    const acc = (priceSource: string | null, incentives = base.yield!.incentives, onchain = true) =>
      ({
        ...base,
        provider: 'accountable',
        apySource: onchain ? 'share-price-30d' : 'accountable-api',
        dataSource: onchain ? 'on-chain' : 'accountable-api',
        apyWindows: { d1: null, d7: 0.04, d30: 0.05 },
        capacityUsed: 0.5,
        yield: { ...base.yield!, incentives },
        accountable: { onchain: onchain ? { priceSource } : null },
      }) as unknown as VaultSummary;
    const chain = vaultRow(gateSummary(acc('Chainlink USDC/ETH × ETH/USD on Ethereum')));
    expect(chain.netApy).toBe(0.05);
    expect(chain.tvlUsd).toBe(1_000_000);
    expect(chain.apyWindows?.d30).toBe(0.05);
    expect(chain.capacityUsed).toBeNull();
    expect(chain.incentives).toEqual([]);
    expect(chain.withheld).toEqual(
      expect.arrayContaining(['capacityUsed', 'incentives', 'totalApy']),
    );
    expect(chain.withheld).not.toContain('netApy');
    const none = vaultRow(gateSummary(acc('Chainlink USDC/ETH × ETH/USD on Ethereum', [])));
    expect(none.withheld).toEqual(['capacityUsed']);
    // No price of ours for the asset: Accountable's USD figure, withheld.
    expect(gateSummary(acc(null)).tvlUsd).toBeNull();
    expect(gateSummary(acc('CoinGecko AUSD/USD')).tvlUsd).toBeNull();
    // No contract reads: Accountable's API throughout.
    const api = vaultRow(gateSummary(acc(null, [], false)));
    expect(api.netApy).toBeNull();
    expect(api.tvlUsd).toBeNull();
    // The loan's maxCapacity read on-chain: capacity used is public.
    const cap = {
      ...acc('Chainlink USDC/USD on Ethereum', []),
      accountable: {
        onchain: { priceSource: 'Chainlink USDC/USD on Ethereum' },
        onchainFields: ['capacity'],
      },
    } as unknown as VaultSummary;
    expect(vaultRow(gateSummary(cap)).capacityUsed).toBe(0.5);
  });

  test('Lagoon capacity used is the vault’s maxCap read on-chain: public', () => {
    const lg = {
      ...base,
      provider: 'lagoon',
      apySource: 'share-price-30d',
      dataSource: 'on-chain',
      capacityUsed: 0.25,
      yield: { ...base.yield!, incentives: [] },
      lagoon: { onchain: { priceSource: 'Chainlink USDC/USD on Ethereum' } },
    } as unknown as VaultSummary;
    expect(vaultRow(gateSummary(lg)).capacityUsed).toBe(0.25);
  });

  test('gating is idempotent', () => {
    const g = gateSummary(upshift);
    expect(gateSummary(g)).toBe(g);
  });
});

describe('sample responses', () => {
  test('no logo, peg or CoinGecko key anywhere in the fixtures', async () => {
    const { SAMPLES } = await import('./samples');
    for (const s of Object.values(SAMPLES)) {
      expect(s.json).not.toMatch(/"[A-Za-z]*(logo|peg|coingecko)[A-Za-z]*":/i);
    }
  });
  test('every fixture row carries withheld and sources', async () => {
    const { SAMPLES } = await import('./samples');
    const j = JSON.parse(SAMPLES['/api/v1/vaults']!.json);
    for (const r of j.data) {
      expect(Array.isArray(r.withheld)).toBe(true);
      expect(Array.isArray(r.sources)).toBe(true);
    }
    expect(j.meta.attribution[0]).toBe('Data: BearingInsider, https://bearinginsider.com');
  });
});

describe('Nest rows: figures read on Plume are on-chain, the rest stay nest-api', () => {
  const nest = (tvlSource: 'on-chain' | 'nest-api', apySource: string) =>
    ({
      ...base,
      provider: 'nest',
      apySource,
      dataSource: 'nest-api',
      nest: { tvlSource, history: [[1, 1]], historyOnchainFrom: 1 },
    }) as unknown as VaultSummary;
  const tagged = (v: VaultSummary, field: string) =>
    tagsOf(gateSummary(v, withPolicy({ 'nest-api': false })))
      .sources.filter((s) => s.field === field)
      .map((s) => s.source);

  test('hub TVL and an on-chain APY window are served even with the API gated', () => {
    const v = nest('on-chain', 'share-price-30d');
    const g = gateSummary(v, withPolicy({ 'nest-api': false }));
    expect(g.tvlUsd).toBe(1_000_000);
    expect(g.netApy).toBe(0.05);
    expect(tagged(v, 'tvlUsd')).toEqual(['on-chain']);
    expect(apySourceKey(v)).toBe('on-chain');
  });

  test('API TVL and an API APY window carry nest-api', () => {
    const v = nest('nest-api', 'nest-api');
    const g = gateSummary(v, withPolicy({ 'nest-api': false }));
    expect(g.tvlUsd).toBeNull();
    expect(g.netApy).toBeNull();
    expect(tagsOf(g).gated).toEqual(['nest-api']);
  });
});

describe('kamino: chain reads are on-chain, vault incentives stay Kamino API', () => {
  const kamino = (k: Record<string, unknown>, apySource = 'kamino-share-price') =>
    ({
      ...base,
      provider: 'kamino',
      apySource,
      dataSource: 'on-chain',
      kamino: k,
    }) as unknown as VaultSummary;
  const chain = { slot: 1 };

  test('TVL is on-chain once the snapshot carries the chain read; API before', () => {
    expect(
      tagsOf(gateSummary(kamino({ chain, series: { apiUntil: null } }))).sources,
    ).toContainEqual(expect.objectContaining({ field: 'tvlUsd', source: 'on-chain' }));
    expect(tagsOf(gateSummary(kamino({}))).sources).toContainEqual(
      expect.objectContaining({ field: 'tvlUsd', source: 'kamino-api' }),
    );
  });

  test('APY is on-chain only when both ends of the window are chain reads', () => {
    expect(apySourceKey(kamino({ chain, realised: { onchain: true } }))).toBe('on-chain');
    expect(apySourceKey(kamino({ chain, realised: { onchain: false } }))).toBe('kamino-api');
    expect(apySourceKey(kamino({ chain }, 'kamino-api'))).toBe('kamino-api');
  });

  test('rewards are tagged Kamino API unless the farm figure is the chain read', () => {
    const incentives = { farm: 0.02, incentives: 0, reserves: 0 };
    const tags = tagsOf(gateSummary(kamino({ chain, realised: { onchain: true }, incentives })));
    expect(tags.sources).toContainEqual(
      expect.objectContaining({ field: 'incentives', source: 'kamino-api' }),
    );
    const farmRewards = { src: 'chain' };
    expect(incentiveSourceKey(kamino({ chain, incentives, farmRewards }))).toBe('on-chain');
    // Kamino's vault incentive APY is in the rows too: API.
    expect(
      incentiveSourceKey(
        kamino({ chain, incentives: { ...incentives, incentives: 0.01 }, farmRewards }),
      ),
    ).toBe('kamino-api');
    expect(incentiveSourceKey(kamino({ chain, incentives, farmRewards: { src: 'api' } }))).toBe(
      'kamino-api',
    );
  });
});

test('kamino liveSince is the vault account’s creation time, on-chain on chain snapshots', async () => {
  mock.module('server-only', () => ({}));
  const { detailRules } = await import('./vault-detail');
  const rule = (k: Record<string, unknown>) =>
    detailRules({ ...base, provider: 'kamino', kamino: k } as unknown as VaultSummary).find(
      (r) => r.path === 'liveSince',
    )?.sources;
  expect(rule({ chain: { slot: 1 }, series: { apiUntil: '2026-12-18' } })).toEqual(['on-chain']);
  expect(rule({})).toEqual(['kamino-api']);
});
