import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * A page that sets its own Open Graph (pageMetadata does) drops every image of its parent folders,
 * so a share card has to sit in the page's own folder, or the link is shared with no image.
 */

const APP = join(import.meta.dir, '../app');
function pages(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return pages(p);
    return n === 'page.tsx' ? [dir] : [];
  });
}

describe('share images', () => {
  for (const dir of pages(APP)) {
    const rel = dir.slice(APP.length + 1);
    if (!readFileSync(join(dir, 'page.tsx'), 'utf8').includes('pageMetadata(')) continue;
    test(`${rel} has its own share card`, () => {
      expect(readdirSync(dir).some((n) => n.startsWith('opengraph-image'))).toBe(true);
    });
  }
});
