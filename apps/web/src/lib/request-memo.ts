import { after } from 'next/server';
import { cache } from 'react';
import { readShared, writeShared } from './shared-cache';
import 'server-only';

const onWorkers = () => globalThis.navigator?.userAgent === 'Cloudflare-Workers';
const shared = new Map<string, { at: number; value: Promise<unknown> }>();

/**
 * One map per React server render, so every component, layout and generateMetadata of a request
 * shares it. Outside a render (route handlers) cache() does not memoise, so each call gets its
 * own map and nothing is shared.
 */
const renderScope = cache(() => new Map<string, Promise<unknown>>());

/**
 * Shares one in-flight load between the callers of one request (page, metadata, footer and the
 * data-status widgets all ask for the universe).
 *
 * - Workers: scoped to the current render only. A promise is never held at module level, because
 *   a pending promise holds sockets owned by the request that started it, and another request
 *   awaiting it leaves the HTML stream open forever. Within one request every branch runs in the
 *   same I/O context, so sharing there is safe (tested 2026-12-08). Without
 *   this, a cold isolate ran the universe load 8 to 15 times per request.
 * - Node: one load shared for up to `ttlMs`, across requests.
 */
export function oncePerRequest<T>(key: string, load: () => Promise<T>, ttlMs = 1_000): Promise<T> {
  if (onWorkers()) {
    const scope = renderScope();
    const hit = scope.get(key);
    if (hit) return hit as Promise<T>;
    const value = load();
    scope.set(key, value);
    value.catch(() => scope.delete(key));
    return value;
  }
  const hit = shared.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as Promise<T>;
  const value = load();
  shared.set(key, { at: Date.now(), value });
  value.catch(() => shared.delete(key));
  return value;
}

const settled = new Map<string, { at: number; value: unknown }>();
const refreshing = new Map<string, number>();

/**
 * oncePerRequest() plus a per-isolate memo of the settled value (never a pending promise, see
 * above). For loaders every page or widget calls.
 *
 * Fresh for `ttlMs`. After that, up to `maxStaleMs`, the old value is served at once and the load
 * runs after the response (`after`, so its I/O belongs to the request that started it and nobody
 * else awaits it); the next request gets the new value. Only a cold isolate, or one idle longer
 * than `maxStaleMs`, waits for the load. Without this every filter click after a minute of
 * quiet waited 1 to 3 s for the universe.
 */
export async function memoized<T>(
  key: string,
  load: () => Promise<T>,
  ttlMs = 60_000,
  maxStaleMs = 15 * 60_000,
  opts: { shared?: boolean } = {},
): Promise<T> {
  const hit = settled.get(key);
  const now = Date.now();
  if (hit && now - hit.at < ttlMs) return hit.value as T;
  const refresh = opts.shared ? sharedLoad(key, load) : load;
  if (hit && now - hit.at < maxStaleMs && scheduleRefresh(key, refresh, now)) return hit.value as T;
  return oncePerRequest(key, async () => {
    // A fresh isolate takes what another one in this location loaded (see shared-cache.ts).
    if (opts.shared) {
      const s = await readShared<T>(key);
      if (s && Date.now() - s.at < maxStaleMs) {
        settled.set(key, s);
        if (Date.now() - s.at >= ttlMs) scheduleRefresh(key, refresh, Date.now());
        return s.value;
      }
    }
    const value = await load();
    const at = Date.now();
    settled.set(key, { at, value });
    if (opts.shared) inBackground(() => writeShared(key, at, value));
    return value;
  });
}

/** `load`, plus the result written to the shared cache. */
const sharedLoad =
  <T>(key: string, load: () => Promise<T>) =>
  async (): Promise<T> => {
    const value = await load();
    await writeShared(key, Date.now(), value);
    return value;
  };

/** Runs after the response when there is a request scope; otherwise not at all. */
function inBackground(task: () => Promise<void>) {
  try {
    after(task);
  } catch {
    // No request scope.
  }
}

/** Starts one background refresh per key (at most every 30 s). False when it cannot be scheduled. */
function scheduleRefresh<T>(key: string, load: () => Promise<T>, now: number): boolean {
  if (now - (refreshing.get(key) ?? 0) < 30_000) return true;
  try {
    refreshing.set(key, now);
    after(async () => {
      try {
        const value = await load();
        settled.set(key, { at: Date.now(), value });
      } catch {
        refreshing.delete(key);
      }
    });
    return true;
  } catch {
    // Outside a request scope (a script, a test): load in the foreground instead.
    refreshing.delete(key);
    return false;
  }
}
