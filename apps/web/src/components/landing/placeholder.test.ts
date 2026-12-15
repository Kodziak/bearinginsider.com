import { describe, expect, test } from 'bun:test';
import { phMask } from './placeholder';

describe('phMask', () => {
  test('leaves no digits or words, keeps spaces and punctuation', () => {
    const m = phMask('Median of 00 products above $100K · as of Dec 00');
    expect(m).not.toMatch(/[0-9]/);
    expect(m).not.toMatch(/Median|products|Dec/);
    expect(m.length).toBe('Median of 00 products above $100K · as of Dec 00'.length);
    expect(phMask('$000.0M')).toBe('$\u2007  . N');
  });
});
