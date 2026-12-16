import { describe, expect, test } from 'bun:test';
import {
  BACKPACK_AUTHORITY,
  TOKEN_2022_PROGRAM,
  backpackIssuerTokens,
  backpackLive,
  backpackMintFromAccount,
  backpackSlug,
} from './backpack-securities';

/**
 * getMultipleAccounts (jsonParsed) value of the BA mint, as api.mainnet-beta.solana.com returned it
 * on 2026-12-16. The mint address is the one Backpack's own article lists for BA.
 */
const BA = 'BArimz1PcKZr8PcPh3tcZ2dg4S7FJLk3cw6R5F8GsHKg';
const baAccount = (over: { owner?: string; freeze?: string | null; name?: string } = {}) => ({
  owner: over.owner ?? TOKEN_2022_PROGRAM,
  lamports: 5728080,
  space: 687,
  executable: false,
  data: {
    program: 'spl-token-2022',
    space: 687,
    parsed: {
      type: 'mint',
      info: {
        decimals: 6,
        freezeAuthority: over.freeze === undefined ? BACKPACK_AUTHORITY : over.freeze,
        isInitialized: true,
        mintAuthority: '2cvL5ctqB4sgDwHW3zYR1wbULu7KeV7UJ9xHcHrTyDyx',
        supply: '572036782',
        extensions: [
          { extension: 'permanentDelegate', state: { delegate: BACKPACK_AUTHORITY } },
          {
            extension: 'scaledUiAmountConfig',
            state: {
              authority: '2cvL5ctqB4sgDwHW3zYR1wbULu7KeV7UJ9xHcHrTyDyx',
              multiplier: '1',
              newMultiplier: '1',
              newMultiplierEffectiveTimestamp: 0,
            },
          },
          {
            extension: 'tokenMetadata',
            state: {
              additionalMetadata: [],
              mint: BA,
              name: over.name ?? 'The Boeing Company - Backpack Securities',
              symbol: 'BA',
              updateAuthority: BACKPACK_AUTHORITY,
              uri: 'https://example.invalid/ba.json',
            },
          },
        ],
      },
    },
  },
});

describe('backpack securities mints', () => {
  test('reads supply, decimals, name and symbol; the address keeps its case', () => {
    const m = backpackMintFromAccount(BA, baAccount());
    expect(m).toEqual({
      mint: BA,
      symbol: 'BA',
      name: 'The Boeing Company',
      decimals: 6,
      supply: 572.036782,
      multiplier: 1,
    });
  });
  test('rejects another owner, another freeze authority, a name without the suffix, a missing account', () => {
    expect(
      backpackMintFromAccount(
        BA,
        baAccount({ owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' }),
      ),
    ).toBeNull();
    expect(backpackMintFromAccount(BA, baAccount({ freeze: null }))).toBeNull();
    expect(
      backpackMintFromAccount(
        BA,
        baAccount({ freeze: 'GAe134qhHiFRKJRR78KXZjqDeMSqHREiA52a2HWfcFSA' }),
      ),
    ).toBeNull();
    expect(backpackMintFromAccount(BA, baAccount({ name: 'The Boeing Company' }))).toBeNull();
    expect(backpackMintFromAccount(BA, null)).toBeNull();
  });
  test('only mints with supply above zero are live, sorted by symbol', () => {
    const base = backpackMintFromAccount(BA, baAccount())!;
    const live = backpackLive([
      { ...base, symbol: 'ZZ', mint: 'z' },
      { ...base, symbol: 'EMPTY', mint: 'e', supply: 0 },
      { ...base, symbol: 'AA', mint: 'a' },
    ]);
    expect(live.map((t) => t.symbol)).toEqual(['AA', 'ZZ']);
  });
  test('issuer tokens carry no ISIN and no price, and keep the mint case', () => {
    const [t] = backpackIssuerTokens([backpackMintFromAccount(BA, baAccount())!]);
    expect(t!.isin).toBeNull();
    expect(t!.price).toBeNull();
    expect(t!.deployments[0]).toEqual({ chainId: 501, address: BA, decimals: 6 });
  });
  test('slug is the lower-cased symbol with -backpack', () => {
    expect(backpackSlug('BRK.B')).toBe('brk-b-backpack');
    expect(backpackSlug('BA')).toBe('ba-backpack');
  });
});
