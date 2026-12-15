import { describe, expect, test } from 'bun:test';
import { CURATED_INCIDENTS } from './curated-incidents';

describe('curated incidents', () => {
  test('a product reason is only given for a product the incident names', () => {
    for (const i of CURATED_INCIDENTS)
      for (const slug of Object.keys(i.productReasons ?? {}))
        expect(i.productSlugs).toContain(slug);
  });
});
