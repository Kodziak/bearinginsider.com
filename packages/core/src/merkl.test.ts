import { describe, expect, test } from 'bun:test';
import fixture from './merkl.fixture.json';
import {
  buildRewardsSnapshot,
  mapOpportunity,
  merklApiOpportunityListSchema,
  merklApiOpportunitySchema,
  merklKey,
  merklOpportunityUrl,
  merklRewardsSnapshotSchema,
  merklPercentToRatio,
  rewardAprByToken,
  secondsToMs,
} from './merkl';

const opps = merklApiOpportunityListSchema.parse(fixture);
const PYUSD_VAULT = '0xb576765fB15505433aF24FEe2c0325895C559FB2';
const AUSD_VAULT = '0x790e4f829fe865d432c4Ea83B8B15F8871415B6c';

describe('merkl units', () => {
  test('percent to ratio and seconds to ms', () => {
    expect(merklPercentToRatio(3.32)).toBeCloseTo(0.0332, 10);
    expect(secondsToMs('1797253200')).toBe(1797253200000);
    expect(secondsToMs(null)).toBeNull();
    expect(secondsToMs('0')).toBeNull();
  });

  test('opportunity url uses the lowercased chain name', () => {
    expect(merklOpportunityUrl(opps[0]!)).toBe(
      `https://app.merkl.xyz/opportunities/ethereum/ERC20LOGPROCESSOR/${PYUSD_VAULT}`,
    );
  });
});

describe('reward split', () => {
  test('single token gets the whole APR', () => {
    const [t, ...rest] = rewardAprByToken(opps[0]!);
    expect(rest).toHaveLength(0);
    expect(t!.symbol).toBe('PYUSD');
    expect(t!.apr).toBeCloseTo(0.0332362458, 8);
  });

  test('two tokens split by daily value and sum to the total', () => {
    const o = opps[1]!;
    const split = rewardAprByToken(o);
    expect(split.map((t) => t.symbol)).toEqual(['WMON', 'AUSD']);
    expect(split.reduce((s, t) => s + t.apr, 0)).toBeCloseTo(merklPercentToRatio(o.apr), 12);
    expect(split[0]!.apr / split[1]!.apr).toBeCloseTo(211.60462622985958 / 176.77331430810602, 10);
  });

  test('no breakdowns, no tokens', () => {
    expect(rewardAprByToken({ ...opps[0]!, rewardsRecord: null })).toEqual([]);
  });
});

describe('buildRewardsSnapshot', () => {
  const wanted = new Set([
    merklKey(1, PYUSD_VAULT),
    merklKey(143, AUSD_VAULT),
    merklKey(1, '0x000000000000000000000000000000000000dEaD'),
  ]);
  const snap = buildRewardsSnapshot(opps, wanted, [1, 143], '2026-12-04T00:00:00.000Z');

  test('matches case-insensitively and reports coverage', () => {
    expect(snap.items.map((i) => i.address)).toEqual([
      PYUSD_VAULT.toLowerCase(),
      AUSD_VAULT.toLowerCase(),
    ]);
    expect(snap.coverage).toEqual({ chains: [1, 143], queried: 3, matched: 2 });
  });

  test('maps rates to ratios and keeps end time and urls', () => {
    const [a] = snap.items;
    expect(a!.aprTotal).toBeCloseTo(0.0332362458, 8);
    expect(a!.nativeApr).toBeCloseTo(0.016056452, 8);
    expect(a!.endsAt).toBe(1796929200 * 1000);
    expect(a!.depositUrl).toBe(`https://app.morpho.org/ethereum/vault/${PYUSD_VAULT}`);
  });

  test('native APR is optional: absent or null maps to null, zero stays zero', () => {
    const base = opps[0]!;
    const { nativeApr: _drop, ...without } = base;
    expect(mapOpportunity(merklApiOpportunitySchema.parse(without)).nativeApr).toBeNull();
    expect(mapOpportunity({ ...base, nativeApr: null }).nativeApr).toBeNull();
    expect(mapOpportunity({ ...base, nativeApr: 0 }).nativeApr).toBe(0);
    expect(mapOpportunity({ ...base, nativeApr: 4.1 }).nativeApr).toBeCloseTo(0.041, 10);
  });

  test('native APR is kept apart from the reward APR', () => {
    const o = mapOpportunity({ ...opps[0]!, nativeApr: 4.1 });
    expect(o.aprTotal).toBeCloseTo(merklPercentToRatio(opps[0]!.apr), 12);
  });

  test('passes its own schema', () => {
    expect(() => merklRewardsSnapshotSchema.parse(snap)).not.toThrow();
  });

  test('ignores non-live opportunities and repeated rows', () => {
    const ended = { ...opps[0]!, id: 'x', status: 'ENDED' };
    const dup = buildRewardsSnapshot([opps[0]!, opps[0]!, ended], wanted, [1], 'now');
    expect(dup.items).toHaveLength(1);
  });

  test('payload drift fails the parse', () => {
    expect(merklApiOpportunityListSchema.safeParse([{ ...fixture[0], apr: 'x' }]).success).toBe(
      false,
    );
  });
});
