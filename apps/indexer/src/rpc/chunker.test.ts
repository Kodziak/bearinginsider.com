import { expect, test } from 'bun:test';
import { AdaptiveRange } from './chunker';
import { isRangeError } from './errors';

test('adaptive range halves and regrows', () => {
  const r = new AdaptiveRange(5000);
  r.shrink();
  r.shrink();
  expect(r.size).toBe(1250);
  for (let i = 0; i < 10; i++) r.grow();
  expect(r.size).toBe(2500);
});

test('recognises range errors from public RPCs', () => {
  expect(isRangeError(new Error('block range too large'))).toBe(true);
  expect(isRangeError(new Error('fetch failed'))).toBe(false);
});
