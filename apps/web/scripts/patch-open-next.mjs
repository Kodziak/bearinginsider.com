// Workarounds for @opennextjs/cloudflare 1.20.19 on Next 16.5.0 (both are upstream bugs; remove them and
// re-test on upgrade). The script fails loudly when a patch no longer applies.
//
//   node scripts/patch-open-next.mjs pre   after `next build`, before `opennextjs-cloudflare build --skipNextBuild`
//   node scripts/patch-open-next.mjs post  after the OpenNext bundle exists
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const web = new URL('..', import.meta.url).pathname;

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === 'node_modules') continue;
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

/** Replace every `needle` in each file under `dir` matching `test`; returns the number of files changed. */
function patch(dir, test, needle, replacement) {
  let n = 0;
  for (const file of walk(dir)) {
    if (!test(file)) continue;
    const src = readFileSync(file, 'utf8');
    if (!src.includes(needle)) continue;
    writeFileSync(file, src.replaceAll(needle, replacement));
    n++;
  }
  return n;
}

const mode = process.argv[2];
let results;

if (mode === 'pre') {
  // The adapter appends `function requireChunk(chunkPath)` to Turbopack's `[turbopack]_runtime.js`, but Next 16.5.0
  // already defines `requireChunk(chunkPath, sourceModuleId)` there (returns a Promise). The duplicate wins, chunk
  // loads return module arrays and SSR hangs with "a3.then is not a function". Rename the runtime's own helper first.
  // OpenNext bundles from the traced copy in .next/standalone, so patch every copy under .next.
  const dir = join(web, '.next');
  const isRuntime = (f) => f.endsWith('[turbopack]_runtime.js');
  results = {
    turbopackRequireChunk:
      patch(
        dir,
        isRuntime,
        'function requireChunk(chunkPath, sourceModuleId)',
        'function requireChunkEntry(chunkPath, sourceModuleId)',
      ) &&
      patch(
        dir,
        isRuntime,
        'requireChunk(chunkPath, sourceModuleId)',
        'requireChunkEntry(chunkPath, sourceModuleId)',
      ),
  };
} else if (mode === 'post') {
  // Next 16.5.0 getMiddlewareConfig() does a raw `require(<distDir>/server/functions-config-manifest.json)` that
  // esbuild cannot inline, so every request 500s with "Dynamic require ... is not supported". This app has no Node
  // middleware/proxy, so the lookup is a no-op.
  results = {
    middlewareConfig: patch(
      join(web, '.open-next/server-functions/default'),
      (f) => f.endsWith('handler.mjs'),
      'getMiddlewareConfig(){if(!process.env.NEXT_MINIMAL)try{',
      'getMiddlewareConfig(){return;try{',
    ),
  };
} else {
  console.error('usage: patch-open-next.mjs pre|post');
  process.exit(2);
}

process.stdout.write(`patch-open-next ${mode}: ${JSON.stringify(results)}\n`);
if (Object.values(results).some((n) => n === 0)) {
  console.error(
    'patch-open-next: a patch did not apply; the build output changed, review this script.',
  );
  process.exit(1);
}
