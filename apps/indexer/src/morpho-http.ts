import { USER_AGENT } from './http';

/**
 * The one door to api.morpho.org for the whole indexer process.
 *
 * Morpho's public API limits per IP (docs.morpho.org/api.md, checked 2026-12-05):
 * 750 requests/min answers 429 with Retry-After 600; 3,334 requests per 10 min is treated as
 * abuse and blocks the IP for 7 days (Retry-After 604800). Every Morpho pipeline shares this
 * limiter, so their runs together stay under half of the abuse threshold, and a 429 pauses all of
 * them instead of each one retrying on its own.
 */

/** Requests allowed in any 10-minute window, across every pipeline. Abuse starts at 3,334. */
const WINDOW_MAX = 1_500;
const WINDOW_MS = 10 * 60_000;
/** Spacing between request starts: at most 240/min, a third of the per-minute limit. */
const MIN_GAP_MS = 250;
/** A Retry-After longer than this is a block, not a hiccup: fail fast until it passes. */
const MAX_WAIT_S = 120;

export class MorphoRateLimited extends Error {}

const starts: number[] = [];
let nextStart = 0;
/** Epoch ms before which no request is sent at all. */
let pausedUntil = 0;
let blocked: { until: number; reason: string } | null = null;
let onBlocked: ((b: { until: number; reason: string }) => void) | null = null;

/**
 * The block lives in this process, so a restart would forget it and the first request after the
 * restart would hit a blocking API again. The CLI restores it from the database at start and
 * stores every new one through `persist`.
 */
export function restoreMorphoBlock(
  saved: { until: number; reason: string } | null,
  persist: (b: { until: number; reason: string }) => void,
): void {
  onBlocked = persist;
  if (saved && saved.until > Date.now()) blocked = saved;
}

async function waitTurn(): Promise<void> {
  for (;;) {
    if (blocked && Date.now() < blocked.until) throw new MorphoRateLimited(blocked.reason);
    const now = Date.now();
    while (starts.length && starts[0]! <= now - WINDOW_MS) starts.shift();
    const windowFree = starts.length < WINDOW_MAX ? 0 : starts[0]! + WINDOW_MS - now;
    const wait = Math.max(windowFree, nextStart - now, pausedUntil - now);
    if (wait <= 0) break;
    await Bun.sleep(Math.min(wait, 30_000));
  }
  const now = Date.now();
  starts.push(now);
  nextStart = now + MIN_GAP_MS;
}

/**
 * fetch() against api.morpho.org through the shared limiter. A 429 pauses every Morpho request
 * for its Retry-After (or one minute) and is returned to the caller; a long Retry-After marks the
 * IP blocked and throws MorphoRateLimited for every call until it passes.
 */
export async function morphoFetch(url: string, init: RequestInit = {}): Promise<Response> {
  await waitTurn();
  // With a key (docs.morpho.org/request-api-key), the same routes are served by the private host
  // under the key's own, higher limits.
  const key = process.env.MORPHO_API_KEY;
  const res = key
    ? await fetch(url.replace('https://api.morpho.org', 'https://private.api.morpho.org'), {
        ...init,
        headers: {
          'user-agent': USER_AGENT,
          ...(init.headers as Record<string, string>),
          'x-api-key': key,
        },
      })
    : await fetch(url, {
        ...init,
        headers: { 'user-agent': USER_AGENT, ...(init.headers as Record<string, string>) },
      });
  if (res.status === 429) {
    const retryAfter = Number(res.headers.get('retry-after') ?? 0);
    const route = new URL(url).pathname;
    if (retryAfter > MAX_WAIT_S) {
      blocked = {
        until: Date.now() + retryAfter * 1_000,
        reason: `morpho ${route} rate limited, retry-after ${retryAfter}s`,
      };
      onBlocked?.(blocked);
      throw new MorphoRateLimited(blocked.reason);
    }
    pausedUntil = Math.max(pausedUntil, Date.now() + Math.max(retryAfter, 60) * 1_000);
  }
  return res;
}

/** For logs: how many requests went out in the last 10 minutes. */
export function morphoRequestsInWindow(): number {
  const cutoff = Date.now() - WINDOW_MS;
  return starts.filter((t) => t > cutoff).length;
}
