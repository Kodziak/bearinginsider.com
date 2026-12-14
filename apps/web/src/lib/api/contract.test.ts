import { describe, expect, test } from 'bun:test';
import { RESPONSE_SCHEMAS } from '@bearing/core/api';
import { SAMPLES } from './samples';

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
});
