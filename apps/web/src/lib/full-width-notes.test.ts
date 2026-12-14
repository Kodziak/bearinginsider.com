import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Notes, footnotes and source lines in data cards run the full width of their card (asked twice,
 * 2026-12-08). Only long-form reading pages keep a measure.
 */
const READING = [
  'components/legal.tsx',
  'components/docs/',
  'app/(app)/methodology/',
  'app/not-found.tsx',
  'app/(landing)/',
];
const CAPPED_NOTE =
  /className="[^"]*\bmax-w-\[\d+(?:ch|px)\][^"]*\btext-(?:muted|faint)\b|className="[^"]*\btext-(?:muted|faint)\b[^"]*\bmax-w-\[\d+(?:ch|px)\]/g;
const root = join(import.meta.dir, '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return n.endsWith('.tsx') ? [p] : [];
  });
}

describe('notes are full width', () => {
  test('no max-w-[..ch|px] on muted note text outside reading pages', () => {
    const bad = files(root)
      .map((f) => relative(root, f))
      .filter((f) => !READING.some((r) => f.startsWith(r)))
      .flatMap((f) =>
        (readFileSync(join(root, f), 'utf8').match(CAPPED_NOTE) ?? []).map((m) => `${f}: ${m}`),
      )
      // Narrow cells inside tables (route lists, names) are not notes.
      .filter((m) => !/truncate|ml-auto|block max-w-\[\d+ch\] text-muted/.test(m));
    expect(bad).toEqual([]);
  });
});
