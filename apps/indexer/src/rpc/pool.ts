import { readChainConfig, rpcEndpoints, type RpcEndpoint } from '@bearing/chains';
import { createPublicClient, http, type PublicClient } from 'viem';
import type { Logger } from '../logger';
import { isRangeError } from './errors';

export type RpcRole = 'logs' | 'archive' | 'any';

interface Member {
  endpoint: RpcEndpoint;
  client: PublicClient;
  cooldownUntil: number;
  nextSlot: number;
  failures: number;
}

const MIN_INTERVAL_MS = 120; // polite pacing per public endpoint (~8 req/s)
const COOLDOWN_MS = 30_000;
const RATE_LIMIT_COOLDOWN_MS = 5_000;

const isRateLimit = (err: unknown) => /\b429\b|rate limit|too many requests/i.test(String(err));

/**
 * Per-chain pool of public RPC endpoints. Routes each call by role (wide-range
 * logs vs archive state), paces requests, and cools down failing endpoints.
 * Range errors are rethrown untouched so the caller can shrink its chunk.
 */
export class RpcPool {
  private readonly members: Member[];

  constructor(
    readonly chainId: number,
    private readonly logger: Logger,
    endpoints: RpcEndpoint[] = rpcEndpoints(chainId),
  ) {
    const chain = readChainConfig(chainId).viem;
    this.members = endpoints.map((endpoint) => ({
      endpoint,
      client: createPublicClient({
        chain,
        transport: http(endpoint.url, { retryCount: 0, timeout: 20_000 }),
      }),
      cooldownUntil: 0,
      nextSlot: 0,
      failures: 0,
    }));
  }

  /** Widest log range any endpoint in the pool supports. */
  get maxLogRange(): number {
    return Math.max(0, ...this.members.map((m) => m.endpoint.maxLogRange));
  }

  get hasArchive(): boolean {
    return this.members.some((m) => m.endpoint.archive);
  }

  private eligible(role: RpcRole, minRange = 0): Member[] {
    return this.members
      .filter((m) =>
        role === 'logs'
          ? m.endpoint.maxLogRange >= Math.max(1, minRange)
          : role === 'archive'
            ? m.endpoint.archive
            : true,
      )
      .toSorted(
        (a, b) =>
          Number(a.cooldownUntil > Date.now()) - Number(b.cooldownUntil > Date.now()) ||
          b.endpoint.maxLogRange - a.endpoint.maxLogRange,
      );
  }

  async call<T>(
    role: RpcRole,
    fn: (client: PublicClient, endpoint: RpcEndpoint) => Promise<T>,
    opts: { minRange?: number; maxAttempts?: number } = {},
  ): Promise<T> {
    const candidates = this.eligible(role, opts.minRange);
    if (candidates.length === 0) {
      throw new Error(`chain ${this.chainId}: no RPC endpoint for role "${role}"`);
    }
    const maxAttempts = opts.maxAttempts ?? 8;
    let lastError: unknown;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      // Healthy endpoint first; if every one is cooling down, wait for the earliest.
      const now = Date.now();
      const member =
        candidates.find((m) => m.cooldownUntil <= now) ??
        candidates.reduce((a, b) => (a.cooldownUntil <= b.cooldownUntil ? a : b));
      const wait = Math.max(member.cooldownUntil, member.nextSlot) - Date.now();
      if (wait > 0) await Bun.sleep(wait);
      member.nextSlot = Date.now() + MIN_INTERVAL_MS;
      try {
        const result = await fn(member.client, member.endpoint);
        member.failures = 0;
        member.cooldownUntil = 0;
        return result;
      } catch (err) {
        if (isRangeError(err)) throw err;
        lastError = err;
        member.failures += 1;
        const base = isRateLimit(err) ? RATE_LIMIT_COOLDOWN_MS : COOLDOWN_MS;
        member.cooldownUntil = Date.now() + base * Math.min(member.failures, 6);
        this.logger.warn(
          {
            chainId: this.chainId,
            url: member.endpoint.url,
            attempt,
            err: String(err).slice(0, 200),
          },
          'rpc call failed',
        );
      }
    }
    throw lastError;
  }

  async finalizedBlock(): Promise<number> {
    const block = await this.call('any', (c) => c.getBlock({ blockTag: 'finalized' }));
    return Number(block.number);
  }
}

const pools = new Map<number, RpcPool>();
export function rpcPool(chainId: number, logger: Logger): RpcPool {
  let pool = pools.get(chainId);
  if (!pool) {
    pool = new RpcPool(chainId, logger);
    pools.set(chainId, pool);
  }
  return pool;
}
