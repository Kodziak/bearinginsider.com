import { describe, expect, test } from 'bun:test';
import { mintInfo } from './jupiter-lend';

describe('mintInfo', () => {
  test('parsed SPL mint to supply and decimals', () => {
    expect(
      mintInfo({ data: { parsed: { type: 'mint', info: { supply: '123456789', decimals: 6 } } } }),
    ).toEqual({ supply: 123456789n, decimals: 6 });
  });
  test('anything else is null', () => {
    expect(mintInfo(null)).toBeNull();
    expect(mintInfo({ data: { parsed: { type: 'account', info: {} } } })).toBeNull();
  });
});
