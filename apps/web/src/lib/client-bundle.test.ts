import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/**
 * What client components may not pull into the browser, followed through their value imports:
 * zod and the core index (about 90 KB compressed), and the long logo lists. Every page pays for
 * what the shell imports, so one careless import slows the whole site.
 */
const ROOT = resolve(import.meta.dir, '..');
const PACKAGES = resolve(ROOT, '../../../packages');

function locate(from: string, spec: string): string | null {
  const base = spec.startsWith('@/')
    ? resolve(ROOT, spec.slice(2))
    : spec.startsWith('.')
      ? resolve(dirname(from), spec)
      : spec === '@bearing/core'
        ? resolve(PACKAGES, 'core/src/index.ts')
        : spec.startsWith('@bearing/core/')
          ? resolve(PACKAGES, 'core/src', spec.slice('@bearing/core/'.length))
          : null;
  if (!base) return spec;
  return (
    ['', '.ts', '.tsx', '/index.ts', '/index.tsx']
      .map((end) => base + end)
      .find((p) => /\.tsx?$/.test(p) && existsSync(p)) ?? null
  );
}

/** Modules a file imports for their values (type-only imports are erased). */
function valueImports(file: string): string[] {
  const src = readFileSync(file, 'utf8');
  return [...src.matchAll(/^(?:import|export)\s+(?!type\b)([\s\S]*?)from\s+'([^']+)'/gm)]
    .filter((m) => !/^\{\s*(type\s+\w+(\s+as\s+\w+)?\s*,?\s*)+\}\s*$/.test(m[1]!))
    .flatMap((m) => locate(file, m[2]!) ?? []);
}

function pathTo(start: string, banned: (id: string) => boolean): string | null {
  const queue = [[start]];
  const seen = new Set([start]);
  for (let path = queue.shift(); path; path = queue.shift()) {
    const at = path.at(-1)!;
    if (!at.startsWith('/')) continue;
    for (const next of valueImports(at)) {
      if (seen.has(next)) continue;
      seen.add(next);
      if (banned(next)) return [...path, next].map((p) => p.replace(`${ROOT}/`, '')).join(' > ');
      queue.push([...path, next]);
    }
  }
  return null;
}

const clients = [...new Bun.Glob('**/*.tsx').scanSync(ROOT)]
  .map((f) => resolve(ROOT, f))
  .filter((f) => readFileSync(f, 'utf8').startsWith("'use client'"));

describe('client components', () => {
  test('do not import zod or the core index', () => {
    const bad = clients.flatMap((f) => pathTo(f, (id) => id === 'zod') ?? []);
    expect(bad).toEqual([]);
  });

  test('do not import the list of equity logos', () => {
    const bad = clients.flatMap((f) => pathTo(f, (id) => id.endsWith('/lib/equity-logo.ts')) ?? []);
    expect(bad).toEqual([]);
  });
});
