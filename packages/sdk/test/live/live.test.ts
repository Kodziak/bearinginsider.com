import { describe, expect, test } from 'bun:test';
import { BearingInsider, BearingInsiderError } from '../../src';

// Run with: BI_BASE_URL=http://localhost:3000 bun run test:live
// Never point this at production in CI. Skips when the API answers 404 (API_PUBLIC off).
const baseUrl = process.env.BI_BASE_URL;
const bi = new BearingInsider({ baseUrl, maxRetries: 0 });

let reachable = false;
if (baseUrl) {
  reachable = await bi.providers.list({ limit: 1 }).then(
    () => true,
    (e) => {
      if (e instanceof BearingInsiderError && e.status === 404) {
        console.error(`live: ${baseUrl} answers 404 (API_PUBLIC is probably off), skipping`);
        return false;
      }
      throw e;
    },
  );
}

describe.skipIf(!baseUrl || !reachable)('live', () => {
  test('vaults.list returns an envelope with source and as-of', async () => {
    const res = await bi.vaults.list({ limit: 3 });
    expect(Array.isArray(res.data)).toBe(true);
    expect(typeof res.meta.source).toBe('string');
    expect(res.meta.generatedAt).toBeTruthy();
    expect(res.meta.total).toBeGreaterThanOrEqual(res.data.length);
  });

  test('vaults.get on the first slug', async () => {
    const first = (await bi.vaults.list({ limit: 1 })).data[0];
    if (!first) return;
    const res = await bi.vaults.get(first.slug);
    expect(res.data.slug).toBe(first.slug);
  });

  test('overview, benchmarks, providers', async () => {
    expect((await bi.overview()).meta.docs).toBeTruthy();
    expect((await bi.benchmarks({ series: false })).data).toBeTruthy();
    expect((await bi.providers.list()).data.length).toBeGreaterThan(0);
  });

  test('unknown vault is a typed 404', async () => {
    const err = await bi.vaults.get('does-not-exist').catch((e) => e);
    expect(err).toBeInstanceOf(BearingInsiderError);
    expect(err.status).toBe(404);
    expect(err.code).toBe('not_found');
  });

  test('openapi document', async () => {
    const doc = await bi.openapi();
    expect(doc.openapi).toBeTruthy();
  });
});
