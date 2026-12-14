import { describe, expect, test } from 'bun:test';
import { checkKey, extractKey, hashKey } from './keys';

const kvWith = (entries: Record<string, string>) => ({
  get: async (k: string) => entries[k] ?? null,
});

describe('keys', () => {
  test('extractKey prefers the header, falls back to ?key=', () => {
    expect(
      extractKey(new Request('https://x.test/a?key=q', { headers: { 'x-api-key': 'h' } })),
    ).toBe('h');
    expect(extractKey(new Request('https://x.test/a?key=q'))).toBe('q');
    expect(extractKey(new Request('https://x.test/a'))).toBeNull();
  });
  test('hashKey is sha-256 hex', async () => {
    expect(await hashKey('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
  test('no key is fine, even without KV', async () => {
    expect(await checkKey(undefined, null)).toEqual({ kind: 'none' });
  });
  test('valid, unknown, revoked, malformed and missing-KV keys', async () => {
    const good = await hashKey('good');
    const bad = await hashKey('revoked');
    const junk = await hashKey('junk');
    const kv = kvWith({
      [`apikey:${good}`]: JSON.stringify({ name: 'acme', tier: 'free' }),
      [`apikey:${bad}`]: JSON.stringify({ name: 'x', tier: 'free', revoked: true }),
      [`apikey:${junk}`]: 'not json',
    });
    expect(await checkKey(kv, 'good')).toEqual({ kind: 'valid', hash: good, name: 'acme' });
    expect(await checkKey(kv, 'revoked')).toEqual({ kind: 'invalid' });
    expect(await checkKey(kv, 'junk')).toEqual({ kind: 'invalid' });
    expect(await checkKey(kv, 'nope')).toEqual({ kind: 'invalid' });
    expect(await checkKey(undefined, 'good')).toEqual({ kind: 'invalid' });
  });
});
