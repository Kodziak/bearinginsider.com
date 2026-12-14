import { defineCloudflareConfig } from '@opennextjs/cloudflare';
import kvIncrementalCache from '@opennextjs/cloudflare/overrides/incremental-cache/kv-incremental-cache';

// Pages are dynamic (`connection()` + DB); the KV incremental cache (R2 is not enabled on this account) only serves the prerendered
// shells. Nothing calls revalidateTag/revalidatePath or `use cache` with tags, so the tag cache
// and revalidation queue are "dummy". Add D1/DO overrides here if that changes.
export default defineCloudflareConfig({
  incrementalCache: kvIncrementalCache,
  tagCache: 'dummy',
  queue: 'dummy',
});
