import { describe, expect, test } from 'bun:test';
import type { VaultSummary } from './data';
import { twinTitles, vaultTitles } from './vault-titles';

const vault = (slug: string, o: Partial<VaultSummary> & { version?: 'v1' | 'v2' } = {}) =>
  ({
    slug,
    name: 'Gauntlet USDC Prime',
    provider: 'morpho',
    chains: [1],
    morpho: o.version ? { version: o.version, symbol: 'gtUSDCp' } : undefined,
    ...o,
  }) as unknown as VaultSummary;

describe('twinTitles', () => {
  test('another chain: the chain', () => {
    const t = twinTitles(vault('a'), [vault('b', { chains: [8453] })], 'Morpho', 'Ethereum');
    expect(t[0]).toBe('Gauntlet USDC Prime (Ethereum): yield and TVL');
  });
  test('same chain, another platform: the platform', () => {
    const t = twinTitles(vault('a'), [vault('b', { provider: 'euler' })], 'Morpho', 'Ethereum');
    expect(t[0]).toBe('Gauntlet USDC Prime (Morpho, Ethereum): yield and TVL');
  });
  test('Morpho V1 and V2 of one vault: the version', () => {
    const t = twinTitles(
      vault('a', { version: 'v2' }),
      [vault('b', { version: 'v1' })],
      'Morpho',
      'Ethereum',
    );
    expect(t[0]).toBe('Gauntlet USDC Prime (Morpho V2, Ethereum): yield and TVL');
  });
  test('nothing else differs: the address', () => {
    const a = 'morpho-1-0x8c106eedad96553e64287a5a6839c3cc78afa3d0';
    const t = twinTitles(
      vault(a, { version: 'v1' }),
      [vault('b', { version: 'v1' })],
      'Morpho',
      'Ethereum',
    );
    expect(t[0]).toBe('Gauntlet USDC Prime (0x8c10…a3d0, Ethereum): yield and TVL');
  });
});

describe('vaultTitles', () => {
  test('a bare token name gets its platform', () => {
    expect(vaultTitles('avkBTCx', undefined, 'Avant')[0]).toBe(
      'avkBTCx on Avant: yield, TVL and risk facts',
    );
  });
  test('a name that says the platform keeps it once', () => {
    expect(vaultTitles('Ethena Staked USDe', undefined, 'Ethena')[0]).toBe(
      'Ethena Staked USDe: yield, TVL and risk facts',
    );
  });
  test('Morpho vaults lead with the symbol when it differs', () => {
    expect(vaultTitles('Gauntlet USDC Prime', 'gtUSDCp', 'Morpho')[0]).toBe(
      'Gauntlet USDC Prime on Morpho (gtUSDCp): yield, TVL and risk facts',
    );
  });
});
