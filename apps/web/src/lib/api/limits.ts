import { API_PUBLIC } from '@/lib/site';

export type LimitClass = 'standard' | 'heavy' | 'mcp';

/** The MCP endpoint has its own public flag; it follows the API until it is split. */
export const MCP_PUBLIC: boolean = API_PUBLIC;

/** Minimal shapes of the Cloudflare bindings used here, so tests can fake them. */
export interface RateLimitBinding {
  limit(opts: { key: string }): Promise<{ success: boolean }>;
}
export interface KvLike {
  get(key: string): Promise<string | null>;
}
export interface AnalyticsBinding {
  writeDataPoint(p: { blobs?: string[]; doubles?: number[]; indexes?: string[] }): void;
}
/** Every binding is optional: when one is missing the matching layer is skipped. */
export interface ApiEnv {
  NEXT_INC_CACHE_KV?: KvLike;
  API_USAGE?: AnalyticsBinding;
  RL_STANDARD?: RateLimitBinding;
  RL_STANDARD_KEYED?: RateLimitBinding;
  RL_HEAVY?: RateLimitBinding;
  RL_HEAVY_KEYED?: RateLimitBinding;
  RL_MCP?: RateLimitBinding;
  RL_MCP_KEYED?: RateLimitBinding;
}

/**
 * Requests per 60 s. Keep in step with wrangler.jsonc: the binding enforces the number, this
 * table only feeds the `x-ratelimit-limit` and `ratelimit-policy` headers.
 */
export const LIMITS: Record<LimitClass, { keyless: number; keyed: number }> = {
  // Keyless: 20 a minute on every class. Higher limits come with a premium key (PREMIUM_USD_MONTH).
  standard: { keyless: 20, keyed: 600 },
  heavy: { keyless: 20, keyed: 200 },
  mcp: { keyless: 20, keyed: 600 },
};
export const WINDOW_SECONDS = 60;

/** Price of a premium key, US dollars a month. Shown in the API, MCP and SDK docs. */
export const PREMIUM_USD_MONTH = 99;

const BINDINGS = {
  standard: ['RL_STANDARD', 'RL_STANDARD_KEYED'],
  heavy: ['RL_HEAVY', 'RL_HEAVY_KEYED'],
  mcp: ['RL_MCP', 'RL_MCP_KEYED'],
} as const;

export interface LimitResult {
  limit: number;
  limited: boolean;
}

/**
 * Counts one request against the class limit. `id` is the client IP, or the key hash for keyed
 * requests. A missing binding or a missing id allows the request (local dev, tests).
 * Workers Rate Limiting is per location and eventually consistent: it is a fair-use fence, not exact.
 */
export async function checkLimit(
  env: ApiEnv | undefined,
  cls: LimitClass,
  keyed: boolean,
  id: string | null,
): Promise<LimitResult> {
  const limit = keyed ? LIMITS[cls].keyed : LIMITS[cls].keyless;
  const binding = env?.[BINDINGS[cls][keyed ? 1 : 0]];
  if (!binding || !id) return { limit, limited: false };
  try {
    const { success } = await binding.limit({ key: id });
    return { limit, limited: !success };
  } catch (e) {
    // Fail open: a broken limiter must not take the API down.
    console.error('rate limit binding failed', e);
    return { limit, limited: false };
  }
}

// --- Circuit breaker (layer 7). Isolate-local: every Worker isolate keeps its own state, so the
// breaker opens per isolate, not globally. That is deliberate: simple, no shared store to fail. ---

export const BREAKER = { failures: 3, windowMs: 60_000, openMs: 60_000, slowMs: 2_000 } as const;

export class Breaker {
  private failures: number[] = [];
  private openUntil = 0;

  isOpen(now = Date.now()): boolean {
    if (now < this.openUntil) return true;
    if (this.openUntil) {
      // Half-open: let the next request through with a clean slate.
      this.openUntil = 0;
      this.failures = [];
    }
    return false;
  }

  /** Records a throw or a slow call. Opens the breaker on the third within the window. */
  failure(now = Date.now()): void {
    this.failures = this.failures.filter((t) => now - t < BREAKER.windowMs);
    this.failures.push(now);
    if (this.failures.length >= BREAKER.failures) this.openUntil = now + BREAKER.openMs;
  }

  reset(): void {
    this.failures = [];
    this.openUntil = 0;
  }
}

/** Route template for analytics: path parameters collapse to `:id`, so cardinality stays low. */
export function pathTemplate(pathname: string): string {
  const literals = new Set(['history', 'returns', 'curated', 'aave', 'openapi.json']);
  return pathname
    .split('/')
    .map((seg, i) => (i >= 4 && seg && !literals.has(seg) ? ':id' : seg))
    .join('/');
}
