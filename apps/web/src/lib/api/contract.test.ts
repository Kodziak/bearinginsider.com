import { describe, expect, test } from 'bun:test';
import { MARKET_PROTOCOL_IDS, Market, RESPONSE_SCHEMAS } from '@bearing/core/api';
import { MARKET_ROW_SAMPLES, SAMPLES } from './samples';

/**
 * Every fixture is parsed against the schema of its endpoint. zod strips unknown keys, so the
 * parsed value must also equal the fixture: a field the schema does not describe fails here.
 */
describe('response contract', () => {
  test('every endpoint has a fixture and every fixture an endpoint', () => {
    expect(Object.keys(SAMPLES).toSorted()).toEqual(Object.keys(RESPONSE_SCHEMAS).toSorted());
  });

  for (const [path, sample] of Object.entries(SAMPLES)) {
    test(`${path} fixture matches its schema`, () => {
      const schema = RESPONSE_SCHEMAS[path];
      expect(schema).toBeDefined();
      const json = JSON.parse(sample.json);
      const r = schema!.safeParse(json);
      if (!r.success) throw new Error(JSON.stringify(r.error.issues.slice(0, 5), null, 2));
      expect(r.data).toEqual(json);
    });
  }

  test('every market platform without a row in the list sample has a row sample', () => {
    const listed = new Set(
      (JSON.parse(SAMPLES['/api/v1/markets']!.json).data as { protocol: string }[]).map(
        (r) => r.protocol,
      ),
    );
    const missing = MARKET_PROTOCOL_IDS.filter((p) => !listed.has(p) && !(p in MARKET_ROW_SAMPLES));
    // Morpho has its own sample in the Morpho vault fixtures; every other protocol needs a row here.
    expect(missing.filter((p) => p !== 'morpho')).toEqual([]);
  });

  for (const [protocol, text] of Object.entries(MARKET_ROW_SAMPLES)) {
    test(`market row sample ${protocol} matches the Market schema`, () => {
      const json = JSON.parse(text);
      const r = Market.safeParse(json);
      if (!r.success) throw new Error(JSON.stringify(r.error.issues.slice(0, 5), null, 2));
      expect(r.data).toEqual(json);
      expect(json.protocol).toBe(protocol);
    });
  }
});
