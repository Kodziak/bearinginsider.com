import { describe, expect, test } from 'bun:test';
import { OPENAPI_SITE_URL } from './generate-config';
import { API_OPERATIONS, buildOpenApi } from './openapi';
import { HISTORY_MAX_DAYS, MAX_QUERY_BYTES } from './common';
import { queryTooLong, resolveRange, vaultsQuery } from './query';

describe('openapi.json', () => {
  test('the committed file equals the generated document', async () => {
    const committed = await Bun.file(new URL('../../openapi.json', import.meta.url)).json();
    expect(committed).toEqual(buildOpenApi(OPENAPI_SITE_URL));
  });

  test('is deterministic', () => {
    expect(buildOpenApi('https://example.com')).toEqual(buildOpenApi('https://example.com'));
  });

  test('every path is GET only, with an operationId, 414 and 429', () => {
    const doc = buildOpenApi(OPENAPI_SITE_URL) as {
      paths: Record<
        string,
        Record<string, { operationId: string; responses: Record<string, unknown> }>
      >;
    };
    const ids = new Set<string>();
    for (const [path, item] of Object.entries(doc.paths)) {
      expect(Object.keys(item)).toEqual(['get']);
      const op = item.get!;
      expect(ids.has(op.operationId)).toBe(false);
      ids.add(op.operationId);
      expect(op.responses['200']).toBeDefined();
      expect(op.responses['414']).toBeDefined();
      expect(op.responses['429']).toBeDefined();
      expect(path.startsWith('/api/v1/')).toBe(true);
    }
    expect(Object.keys(doc.paths)).toHaveLength(API_OPERATIONS.length);
  });

  test('has no dangling $ref', () => {
    const text = JSON.stringify(buildOpenApi(OPENAPI_SITE_URL));
    const doc = JSON.parse(text) as { components: { schemas: object; responses: object } };
    for (const m of text.matchAll(/"\$ref":"#\/components\/(schemas|responses)\/([^"]+)"/g)) {
      const bag = doc.components[m[1] as 'schemas' | 'responses'] as Record<string, unknown>;
      expect(bag[m[2]!]).toBeDefined();
    }
    expect(text).not.toContain('__shared');
  });
});

describe('size caps', () => {
  test('list limit defaults to 50 and stops at 500', () => {
    expect(vaultsQuery.parse({}).limit).toBe(50);
    expect(vaultsQuery.safeParse({ limit: '500' }).success).toBe(true);
    expect(vaultsQuery.safeParse({ limit: '501' }).success).toBe(false);
  });

  test('a history range is two years at most', () => {
    const day = 86_400_000;
    const now = Date.parse('2026-12-08T00:00:00Z');
    expect(resolveRange({}, now)).toEqual({
      ok: true,
      from: now - HISTORY_MAX_DAYS * day,
      to: now,
    });
    expect(resolveRange({ from: now - HISTORY_MAX_DAYS * day, to: now }, now).ok).toBe(true);
    const r = resolveRange({ from: now - (HISTORY_MAX_DAYS + 1) * day, to: now }, now);
    expect(r.ok).toBe(false);
    expect(resolveRange({ from: now - 1000 * day }, now).ok).toBe(false);
  });

  test('a query string over 2 KB is too long', () => {
    expect(queryTooLong(`?a=${'x'.repeat(MAX_QUERY_BYTES - 2)}`, MAX_QUERY_BYTES)).toBe(false);
    expect(queryTooLong(`?a=${'x'.repeat(MAX_QUERY_BYTES)}`, MAX_QUERY_BYTES)).toBe(true);
    expect(queryTooLong('', MAX_QUERY_BYTES)).toBe(false);
  });
});
