import { initOpenNextCloudflareForDev } from '@opennextjs/cloudflare';
import type { NextConfig } from 'next';
import { fileURLToPath } from 'node:url';

const nextConfig: NextConfig = {
  output: 'standalone',
  // Monorepo: trace workspace packages from the repo root into the standalone bundle.
  outputFileTracingRoot: fileURLToPath(new URL('../..', import.meta.url)),
  transpilePackages: ['@bearing/db', '@bearing/chains', '@bearing/registry', '@bearing/core'],
  // Cache Components stay off: on Cloudflare Workers (OpenNext 1.20) runtime prerendering hangs on
  // `Math.random()`/`setTimeout()` and pages never finish streaming (seen 2026-12-04 on /yields).
  // Every data page is request-time anyway (connection() + DB reads); data.ts memoises for 60 s.
  reactCompiler: true,
  // Build stamp: the shared cache (src/lib/shared-cache.ts) keys on it, so a deploy never reads
  // a value of an older shape.
  env: { BEARING_BUILD: Date.now().toString(36) },
  turbopack: {
    rules: {
      '*.css': { loaders: ['@tailwindcss/turbopack'], as: '*.css' },
    },
  },
};

// Lets `next dev` read Cloudflare bindings (Hyperdrive) from wrangler.jsonc.
if (process.env.NODE_ENV === 'development') initOpenNextCloudflareForDev();

export default nextConfig;
