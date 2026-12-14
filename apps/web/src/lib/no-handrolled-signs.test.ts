import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Guard for "-0.00%" (2026-12-08): a hand-rolled `v < 0 ? '−' : '+'` prints a minus for a value
 * that rounds to zero. Use signed(), signedPct(), signedUsd() or pct() from lib/format.ts, which
 * drop the sign at the printed precision. The files below were checked and round before signing;
 * add to this list only with the same check.
 */
const ALLOWED: Record<string, number> = {
  'lib/format.ts': 3,
  'lib/yield-sources.ts': 1,
  'components/returns/periodic-returns.tsx': 2,
  'components/returns/monthly-heatmap.tsx': 2,
  'components/vault/flows-year-card.tsx': 1,
  'app/(app)/vaults/[slug]/page.tsx': 1,
};

const SIGN = /\?\s*'[-−+]'\s*:\s*'[-−+]'/g;
const root = join(import.meta.dir, '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(ts|tsx)$/.test(n) && !/\.test\./.test(n) ? [p] : [];
  });
}

describe('signs come from lib/format.ts', () => {
  test('no new hand-rolled +/− ternaries', () => {
    const found: Record<string, number> = {};
    for (const f of files(root)) {
      const n = readFileSync(f, 'utf8').match(SIGN)?.length ?? 0;
      if (n) found[relative(root, f)] = n;
    }
    const extra = Object.entries(found).filter(([f, n]) => n > (ALLOWED[f] ?? 0));
    expect(extra).toEqual([]);
  });
});
