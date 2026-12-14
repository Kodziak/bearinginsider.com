import { describe, expect, test } from 'bun:test';
import { computeRetryDelay, parseRetryAfter, serializeQuery } from '../../src/http';
import pkg from '../../package.json';
import { VERSION } from '../../src';

describe('computeRetryDelay', () => {
  test('retry-after wins and is capped at 60 s', () => {
    expect(computeRetryDelay(0, 2, 500)).toBe(2000);
    expect(computeRetryDelay(0, 600, 500)).toBe(60_000);
    expect(computeRetryDelay(3, 0, 500)).toBe(0);
  });

  test('exponential backoff with jitter inside [ceiling/2, ceiling]', () => {
    expect(computeRetryDelay(0, undefined, 500, () => 0)).toBe(250);
    expect(computeRetryDelay(0, undefined, 500, () => 1)).toBe(500);
    expect(computeRetryDelay(2, undefined, 500, () => 1)).toBe(2000);
    expect(computeRetryDelay(20, undefined, 500, () => 1)).toBe(8000);
  });
});

describe('parseRetryAfter', () => {
  test('seconds, dates, junk', () => {
    expect(parseRetryAfter('5')).toBe(5);
    expect(parseRetryAfter(' 1.5 ')).toBe(1.5);
    expect(parseRetryAfter(null)).toBeUndefined();
    expect(parseRetryAfter('soon')).toBeUndefined();
    const now = Date.parse('2026-12-08T00:00:00Z');
    expect(parseRetryAfter('Tue, 08 Dec 2026 00:00:10 GMT', now)).toBe(10);
  });
});

describe('serializeQuery', () => {
  test('skips undefined and null, formats dates, booleans and arrays', () => {
    expect(
      serializeQuery({
        a: undefined,
        b: null,
        c: 0,
        d: false,
        e: new Date('2026-12-08T00:00:00Z'),
        f: [1, 2],
      }),
    ).toBe('?c=0&d=false&e=2026-12-08T00%3A00%3A00.000Z&f=1%2C2');
    expect(serializeQuery({ a: undefined })).toBe('');
    expect(serializeQuery(undefined)).toBe('');
  });
});

test('VERSION matches package.json', () => {
  expect(VERSION).toBe(pkg.version);
});
