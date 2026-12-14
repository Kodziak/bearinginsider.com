import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Fails when packages/core/openapi.json changed and `bun run generate` was not run.
test('src/generated/schema.d.ts is up to date with ../core/openapi.json', () => {
  const root = join(import.meta.dir, '../..');
  const dir = mkdtempSync(join(tmpdir(), 'bi-sdk-'));
  try {
    const out = join(dir, 'schema.d.ts');
    const res = Bun.spawnSync(
      [
        join(root, 'node_modules/.bin/openapi-typescript'),
        join(root, '../core/openapi.json'),
        '-o',
        out,
      ],
      { cwd: root, stderr: 'pipe', stdout: 'pipe' },
    );
    expect(res.exitCode, res.stderr.toString()).toBe(0);
    const fresh = readFileSync(out, 'utf8');
    const committed = readFileSync(join(root, 'src/generated/schema.d.ts'), 'utf8');
    expect(
      committed === fresh,
      'schema.d.ts is stale: run `bun run generate` in packages/sdk',
    ).toBe(true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
