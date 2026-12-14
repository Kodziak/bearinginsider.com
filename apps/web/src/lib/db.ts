import { createDb, type Database } from '@bearing/db';
import { getCloudflareContext } from '@opennextjs/cloudflare';
import 'server-only';

const globalForDb = globalThis as unknown as { db?: Database };

/** True inside a Worker (deployed or `wrangler dev`), false on Node (next dev, Docker). */
const onWorkers = () => globalThis.navigator?.userAgent === 'Cloudflare-Workers';

/**
 * Workers must not share I/O objects (sockets) between requests or between concurrent render
 * branches: a socket opened in one context hangs when another uses it (seen 2026-12-04 on
 * /yields and vault pages, whose streams never closed). So every call gets a fresh
 * client (up to 6 connections, so one loader's parallel queries do not queue). Hyperdrive owns the real pool, so this is cheap. `fetch_types: false` skips a catalog
 * round-trip (the web app reads no array columns).
 */
function workersDb(): Database {
  const { env } = getCloudflareContext();
  return createDb(env.HYPERDRIVE.connectionString, 6, { fetch_types: false, idle_timeout: 5 });
}

/**
 * Node (dev, Docker standalone): one pool per process from DATABASE_URL, surviving hot reloads.
 * Created on first use, so `next build` never needs DATABASE_URL.
 */
export function getDb(): Database {
  if (onWorkers()) return workersDb();
  return (globalForDb.db ??= createDb(process.env.DATABASE_URL, 5));
}
