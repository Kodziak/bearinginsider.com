#!/usr/bin/env node
// Generates an API key and prints the command that stores its hash in KV.
// Usage: node scripts/api-key.mjs <name> [--revoked]
// The key is printed once, to this terminal, and never stored. Only its SHA-256 goes to KV.
// KV namespace: NEXT_INC_CACHE_KV (id from wrangler.jsonc), key prefix "apikey:".
import { createHash, randomBytes } from 'node:crypto';

const name = process.argv[2];
if (!name || name.startsWith('--')) {
  console.error('Usage: node scripts/api-key.mjs <name> [--revoked]');
  process.exit(1);
}
const revoked = process.argv.includes('--revoked');
const key = `bi_${randomBytes(24).toString('base64url')}`;
const hash = createHash('sha256').update(key).digest('hex');
const value = JSON.stringify({ name, tier: 'free', ...(revoked ? { revoked: true } : {}) });

console.log(`API key (shown once): ${key}\n`);
console.log('Store it (run from apps/web, you run this, it is not run for you):');
console.log(
  `  bunx wrangler@4.170.0 kv key put "apikey:${hash}" '${value}' --binding NEXT_INC_CACHE_KV --remote\n`,
);
console.log(
  'Revoke later: put the same key again with {"revoked":true} (use --revoked), or kv key delete.',
);
