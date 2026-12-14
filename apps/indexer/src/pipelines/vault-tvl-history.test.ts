import { expect, test } from 'bun:test';
import {
  lagoonTrackedVaults,
  readSharePrices,
  readShareUnits,
  readVaults,
} from './vault-tvl-history';

test('lagoonTrackedVaults keeps indexed chains and lowercases addresses', () => {
  const out = lagoonTrackedVaults([
    { chainId: 1, address: '0xABC', asset: { address: '0xDEF', decimals: 6 }, inceptionAt: 100 },
    { chainId: 999, address: '0x1', asset: { address: '0x2', decimals: 18 }, inceptionAt: null },
  ]);
  expect(out).toEqual([
    {
      provider: 'lagoon',
      chainId: 1,
      address: '0xabc',
      asset: '0xdef',
      assetDecimals: 6,
      inceptionAt: 100,
    },
  ]);
});

const vault = (address: string, assetDecimals: number) => ({
  provider: 'euler',
  chainId: 1,
  address,
  asset: '0xasset',
  assetDecimals,
  inceptionAt: null,
});

// A fake client: multicall answers from a table of [status, value], in call order.
const fakeCall = (answers: ([true, bigint] | [false])[]) =>
  (async (fn: (c: unknown) => Promise<unknown>) =>
    fn({
      multicall: async (args: {
        contracts: { functionName: string; args?: readonly bigint[] }[];
      }) => {
        calls.push(args.contracts);
        return answers.map((a) =>
          a[0] ? { status: 'success', result: a[1] } : { status: 'failure', error: new Error('x') },
        );
      },
    })) as never;
const calls: { functionName: string; args?: readonly bigint[] }[][] = [];

test('readVaults reads totalAssets and one share of convertToAssets per vault', async () => {
  calls.length = 0;
  const vaults = [vault('0xa', 6), vault('0xb', 18), vault('0xc', 6)];
  const out = await readVaults(
    fakeCall([[true, 100n], [true, 1_050_000n], [true, 5n], [false], [false], [false]]),
    vaults,
    10n,
    new Map([['0xb', 10n ** 18n]]),
  );
  expect(out.get('0xa')).toEqual({ totalAssets: 100n, sharePrice: 1_050_000n });
  expect(out.get('0xb')).toEqual({ totalAssets: 5n, sharePrice: null });
  expect(out.has('0xc')).toBe(false);
  expect(calls[0]!.map((c) => c.functionName)).toEqual([
    'totalAssets',
    'convertToAssets',
    'totalAssets',
    'convertToAssets',
    'totalAssets',
    'convertToAssets',
  ]);
  // unit: the vault's own decimals when known, the asset's decimals otherwise
  expect(calls[0]![1]!.args).toEqual([10n ** 6n]);
  expect(calls[0]![3]!.args).toEqual([10n ** 18n]);
});

test('readSharePrices skips failed calls', async () => {
  const out = await readSharePrices(
    fakeCall([[true, 7n], [false]]),
    [vault('0xa', 6), vault('0xb', 6)],
    10n,
    new Map(),
  );
  expect([...out]).toEqual([['0xa', 7n]]);
});

test('readShareUnits falls back to asset decimals', async () => {
  const out = await readShareUnits(fakeCall([[true, 18n], [false]]), [
    vault('0xa', 6),
    vault('0xb', 6),
  ]);
  expect(out.get('0xa')).toBe(10n ** 18n);
  expect(out.get('0xb')).toBe(10n ** 6n);
});
