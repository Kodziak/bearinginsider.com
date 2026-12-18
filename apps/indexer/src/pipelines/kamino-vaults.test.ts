import { describe, expect, test } from 'bun:test';
import {
  KFARMS_PROGRAM,
  KLEND_PROGRAM,
  KVAULT_PROGRAM,
  SPL_TOKEN_PROGRAM,
  USER_STATE_SLICE,
  type KaminoHistorySnapshot,
} from '@bearing/core';
import fixture from '../../../../packages/core/src/kamino-chain.fixture.json';
import farms from '../../../../packages/core/src/kamino-farms.fixture.json';
import type { RpcCtx } from './backpack-securities';
import { collectKaminoSnapshot, type Counter } from './kamino-vaults';

const VAULT = fixture.vault.address;
const zstd = (data: string) => [data, 'base64+zstd'];

const FARM = '2CrFm3WpRvsdDx3T8G3BNct9KSncRzutkucZSv9mHEWQ';
const b64 = (b: Buffer) => [b.toString('base64'), 'base64'];
/** Token-account slices: two holders, one empty account. */
const tokenAccounts = [1n, 0n, 5n].map((amount, i) => {
  const d = Buffer.alloc(40, i + 1);
  d.writeBigUInt64LE(amount, 32);
  return { account: { owner: SPL_TOKEN_PROGRAM, data: b64(d) } };
});
/** Farm stakers: one new owner, one already holding (counted once). */
const stakers = [1, 3].map((n) => {
  const d = Buffer.alloc(USER_STATE_SLICE.length, 0);
  d.fill(n, 0, 32);
  d.writeBigUInt64LE(1n, 360);
  return {
    account: {
      owner: KFARMS_PROGRAM,
      data: [Buffer.from(Bun.zstdCompressSync(d)).toString('base64'), 'base64+zstd'],
    },
  };
});

/**
 * A fake RPC answering from the fixtures: one vault, its reserves, a market name, the share mint,
 * the vault's farm (the Sentora farm's bytes, issuing PYUSD, which has no reserve here), holders.
 */
function fakeRpc(calls: string[] = [], farm: 'ok' | 'throw' | 'garbage' = 'ok'): RpcCtx {
  const reserves = new Map(fixture.reserves.map((r) => [r.address, r.data]));
  const name = Buffer.alloc(32);
  name.write('Test Market');
  return {
    sleep: async () => {},
    warn: () => {},
    call: async (method, params) => {
      const ctx = { slot: fixture.slot };
      if (method === 'getProgramAccounts') {
        const program = params[0] as string;
        calls.push(`gpa:${program}`);
        if (program === SPL_TOKEN_PROGRAM) return tokenAccounts;
        if (program === KFARMS_PROGRAM) return stakers;
        if (program === KLEND_PROGRAM) return [];
        return {
          context: ctx,
          value: [
            { pubkey: VAULT, account: { owner: KVAULT_PROGRAM, data: zstd(fixture.vault.data) } },
          ],
        };
      }
      if (method === 'getBlockTime') return fixture.blockTime;
      if (method === 'getMultipleAccounts') {
        const [keys, opts] = params as [string[], { encoding: string; dataSlice?: unknown }];
        if (farm === 'throw' && keys.includes(FARM)) throw new Error('farm read down');
        return {
          context: ctx,
          value: keys.map((k) => {
            if (opts.encoding === 'jsonParsed')
              return { data: { parsed: { type: 'mint', info: { supply: '1000', decimals: 6 } } } };
            if (opts.dataSlice)
              return { owner: KLEND_PROGRAM, data: [name.toString('base64'), 'base64'] };
            if (k === FARM && farm === 'garbage')
              return { owner: KFARMS_PROGRAM, data: b64(Buffer.alloc(64, 7)) };
            if (k === FARM) return { owner: KFARMS_PROGRAM, data: zstd(farms.farms[0]!.data) };
            const r = reserves.get(k);
            return r ? { owner: KLEND_PROGRAM, data: zstd(r) } : null;
          }),
        };
      }
      throw new Error(`unexpected ${method}`);
    },
  };
}

const metrics = { numberOfHolders: 20, apyFarmRewards: '0.01', apy30d: '0.04' };

describe('collectKaminoSnapshot', () => {
  test('lists the vault from the chain, appends today, keeps stored days', async () => {
    const counter: Counter = { http: 0, rpc: 0 };
    const today = new Date(fixture.blockTime * 1000).toISOString().slice(0, 10);
    const history: KaminoHistorySnapshot = {
      fetchedAt: '2026-12-17T00:00:00.000Z',
      vaults: { [VAULT]: [{ day: '2026-12-10', tokensPerShare: 1.02, tvlUsd: 1 }] },
    };
    const urls: string[] = [];
    const { snapshot, history: out } = await collectKaminoSnapshot(
      {
        rpc: fakeRpc(),
        counter,
        warn: () => {},
        nowMs: fixture.blockTime * 1000,
        api: async (url) => {
          urls.push(url);
          return url.includes('/history') ? [] : metrics;
        },
      },
      { history },
    );
    expect(snapshot.vaults).toHaveLength(1);
    const v = snapshot.vaults[0]!;
    expect(v.name).toBe('Galaxy USDT');
    // Holders from the scan: token owners 1 and 3 (2 is empty), staker 1 again and 3: two.
    expect(v.holders).toBe(2);
    expect(v.holdersRead?.src).toBe('chain');
    // The farm issues PYUSD, priced by no reserve read here: Kamino's figure, with the reason.
    expect(v.farmRewards).toMatchObject({
      farm: FARM,
      src: 'api',
      reason: 'a reward token has no on-chain price',
      api: 0.01,
    });
    expect(v.incentives.farm).toBe(0.01);
    expect(v.allocations.every((a) => a.market === 'Test Market')).toBe(true);
    expect(v.chain?.sharesSupply).toBe(0.001);
    expect(snapshot.slot).toBe(fixture.slot);
    expect(snapshot.apiOk).toBe(true);
    // Stored series kept, today's chain point appended; the API history call did not replace it.
    expect(out.vaults[VAULT]!.map((d) => [d.day, d.src])).toEqual([
      ['2026-12-10', undefined],
      [today, 'chain'],
    ]);
    expect(urls.some((u) => u.includes('start=2026-12-07'))).toBe(true);
    // 5 vault reads, the farm, one reward-price lookup, two holder scans.
    expect(counter.rpc).toBe(9);
  });

  test('a failed API call keeps the vault, carrying the previous row', async () => {
    const counter: Counter = { http: 0, rpc: 0 };
    const ok = await collectKaminoSnapshot({
      rpc: fakeRpc(),
      counter,
      warn: () => {},
      nowMs: fixture.blockTime * 1000,
      api: async (url) => (url.includes('/history') ? [] : metrics),
    });
    const { snapshot } = await collectKaminoSnapshot(
      {
        rpc: fakeRpc(),
        counter,
        warn: () => {},
        nowMs: fixture.blockTime * 1000 + 3_600_000,
        api: async () => {
          throw new Error('down');
        },
      },
      {
        history: ok.history,
        snapshot: { snapshot: ok.snapshot, fetchedAt: ok.snapshot.fetchedAt },
      },
    );
    expect(snapshot.vaults).toHaveLength(1);
    expect(snapshot.vaults[0]!.holders).toBe(2);
    expect(snapshot.vaults[0]!.api?.carried).toBe(true);
    expect(snapshot.apiOk).toBe(false);
    expect(snapshot.historyOk).toBe(false);
  });
});

test('a vault whose series has no API point asks for the 90-day window and keeps its chain days', async () => {
  const counter: Counter = { http: 0, rpc: 0 };
  const today = new Date(fixture.blockTime * 1000).toISOString().slice(0, 10);
  const urls: string[] = [];
  const { history } = await collectKaminoSnapshot(
    {
      rpc: fakeRpc(),
      counter,
      warn: () => {},
      nowMs: fixture.blockTime * 1000,
      api: async (url) => {
        urls.push(url);
        if (!url.includes('/history')) return metrics;
        return [
          { timestamp: '2026-12-01T00:00:00.000Z', tokensPerShare: '1.01', tvl: '5' },
          { timestamp: `${today}T00:00:00.000Z`, tokensPerShare: '1.02', tvl: '5' },
        ];
      },
    },
    {
      history: {
        fetchedAt: today,
        vaults: { [VAULT]: [{ day: today, tokensPerShare: 1.03, tvlUsd: 1, src: 'chain' }] },
      },
    },
  );
  expect(urls.find((u) => u.includes('/history'))).toContain('start=2026-09-');
  // API day merged in; today's chain point wins over the API point of the same day.
  expect(history.vaults[VAULT]!.map((d) => [d.day, d.src, d.tokensPerShare])).toEqual([
    ['2026-12-01', 'api', 1.01],
    [today, 'chain', 1.03],
  ]);
});

test.each(['throw', 'garbage'] as const)(
  'a farm read that fails (%s) leaves holders and the farm APY to the fallbacks',
  async (mode) => {
    const counter: Counter = { http: 0, rpc: 0 };
    const { snapshot } = await collectKaminoSnapshot({
      rpc: fakeRpc([], mode),
      counter,
      warn: () => {},
      nowMs: fixture.blockTime * 1000,
      api: async (url) => (url.includes('/history') ? [] : metrics),
    });
    const v = snapshot.vaults[0]!;
    // Not a token-only count stored as a chain read: Kamino's figure, tagged.
    expect(v.holders).toBe(20);
    expect(v.holdersRead).toMatchObject({ src: 'api', carried: false });
    expect(v.farmRewards).toMatchObject({ src: 'api', reason: 'farm read failed' });
    expect(v.incentives.farm).toBe(0.01);
  },
);
