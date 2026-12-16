import { describe, expect, test } from 'bun:test';
import { BACKPACK_AUTHORITY, TOKEN_2022_PROGRAM } from '@bearing/core';
import { collectBackpack, type RpcCtx } from './backpack-securities';

const BA = 'BackpackMint11111111111111111111111111111111';
const account = {
  owner: TOKEN_2022_PROGRAM,
  data: {
    program: 'spl-token-2022',
    parsed: {
      type: 'mint',
      info: {
        decimals: 6,
        freezeAuthority: BACKPACK_AUTHORITY,
        supply: '572036782',
        extensions: [
          { extension: 'scaledUiAmountConfig', state: { multiplier: '1' } },
          {
            extension: 'tokenMetadata',
            state: { name: 'The Boeing Company - Backpack Securities', symbol: 'BA' },
          },
        ],
      },
    },
  },
};

/** An RPC whose wallet holds `held`; only `mints` are Backpack Securities mints on chain. */
function fakeRpc(held: string[], mints: string[]): RpcCtx {
  return {
    sleep: async () => {},
    warn: () => {},
    call: async (method, params) => {
      if (method === 'getTokenAccountsByOwner')
        return {
          value: held.map((mint) => ({ account: { data: { parsed: { info: { mint } } } } })),
        };
      if (method === 'getMultipleAccounts')
        return {
          context: { slot: 482_000_000 },
          value: (params[0] as string[]).map((k) => (mints.includes(k) ? account : null)),
        };
      if (method === 'getBlockTime') return 1_800_000_100;
      throw new Error(`unexpected ${method}`);
    },
  };
}

describe('collectBackpack', () => {
  test('lists the wallet’s mints that are confirmed on chain, each once', async () => {
    const snap = await collectBackpack(fakeRpc([BA, 'other', BA], [BA]), null);
    expect(snap.tokens.map((t) => t.mint)).toEqual([BA]);
    expect(snap.tokens[0]!.supply).toBeCloseTo(572.036782);
    expect(snap.discovery.accounts).toBe(2);
  });
  test('a mint the last snapshot had stays when it left the wallet', async () => {
    const first = await collectBackpack(fakeRpc([BA], [BA]), null);
    const snap = await collectBackpack(fakeRpc(['new'], [BA, 'new']), first);
    expect(snap.tokens.map((t) => t.mint).toSorted()).toEqual([BA, 'new'].toSorted());
  });
  test('an empty wallet answer fails the run, so the last snapshot stays', async () => {
    const first = await collectBackpack(fakeRpc([BA], [BA]), null);
    expect(collectBackpack(fakeRpc([], [BA]), first)).rejects.toThrow('no mint found');
  });
});
