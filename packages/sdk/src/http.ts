import { BearingInsiderError } from './errors';
import type { ApiErrorBody } from './types';

export const RETRY_STATUSES: ReadonlySet<number> = new Set([429, 500, 502, 503, 504]);
export const MAX_RETRY_AFTER_MS = 60_000;
const MAX_BACKOFF_MS = 8_000;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface HttpConfig {
  baseUrl: string;
  apiKey: string | undefined;
  fetch: FetchLike;
  timeoutMs: number;
  maxRetries: number;
  retryDelayMs: number;
  userAgent: string | undefined;
  random: () => number;
}

/** Seconds from a `retry-after` header (delta-seconds or HTTP date), or undefined. */
export function parseRetryAfter(
  value: string | null | undefined,
  now = Date.now(),
): number | undefined {
  if (value == null) return undefined;
  const trimmed = value.trim();
  if (trimmed === '') return undefined;
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  const at = Date.parse(trimmed);
  if (Number.isNaN(at)) return undefined;
  return Math.max(0, (at - now) / 1000);
}

/** Delay before retry number `attempt` (0 = first retry), in milliseconds. */
export function computeRetryDelay(
  attempt: number,
  retryAfterSeconds: number | undefined,
  baseMs: number,
  random: () => number = Math.random,
): number {
  if (retryAfterSeconds !== undefined) {
    return Math.min(retryAfterSeconds * 1000, MAX_RETRY_AFTER_MS);
  }
  const ceiling = Math.min(baseMs * 2 ** attempt, MAX_BACKOFF_MS);
  // Equal jitter: half fixed, half random.
  return ceiling / 2 + random() * (ceiling / 2);
}

/** Query string: skips undefined and null, joins arrays with commas, dates as ISO. */
export function serializeQuery(params: object | undefined): string {
  if (!params) return '';
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    if (value instanceof Date) search.set(key, value.toISOString());
    else if (Array.isArray(value)) search.set(key, value.join(','));
    else search.set(key, String(value));
  }
  const text = search.toString();
  return text === '' ? '' : `?${text}`;
}

export function isBrowser(): boolean {
  const g = globalThis as Record<string, unknown>;
  return typeof g.document !== 'undefined' || typeof g.WorkerGlobalScope !== 'undefined';
}

function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function failureFromBody(
  status: number,
  body: unknown,
  retryAfter: number | undefined,
  requestUrl: string,
): BearingInsiderError {
  const err = (body as Partial<ApiErrorBody> | null)?.error;
  return new BearingInsiderError({
    status,
    code: typeof err?.code === 'string' ? err.code : `http_${status}`,
    message:
      typeof err?.message === 'string' ? err.message : `Request failed with status ${status}`,
    issues: Array.isArray(err?.issues) ? err.issues : undefined,
    retryAfter,
    requestUrl,
  });
}

/** One attempt. Resolves with parsed JSON or throws BearingInsiderError. */
async function attempt<T>(
  cfg: HttpConfig,
  url: string,
  signal: AbortSignal | undefined,
): Promise<T> {
  if (signal?.aborted) {
    throw new BearingInsiderError({
      code: 'aborted',
      message: 'Request aborted',
      requestUrl: url,
      cause: signal.reason,
    });
  }
  const controller = new AbortController();
  let timedOut = false;
  const onAbort = () => controller.abort(signal?.reason);
  if (signal?.aborted) controller.abort(signal.reason);
  else signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, cfg.timeoutMs);

  const headers: Record<string, string> = { accept: 'application/json' };
  if (cfg.apiKey) headers['x-api-key'] = cfg.apiKey;
  if (cfg.userAgent && !isBrowser()) headers['user-agent'] = cfg.userAgent;

  try {
    let res: Response;
    let text: string;
    try {
      res = await cfg.fetch(url, { method: 'GET', headers, signal: controller.signal });
      text = await res.text();
    } catch (cause) {
      if (signal?.aborted) {
        throw new BearingInsiderError({
          code: 'aborted',
          message: 'Request aborted',
          requestUrl: url,
          cause,
        });
      }
      if (timedOut) {
        throw new BearingInsiderError({
          code: 'timeout',
          message: `Request timed out after ${cfg.timeoutMs} ms`,
          requestUrl: url,
          cause,
        });
      }
      throw new BearingInsiderError({
        code: 'network_error',
        message: cause instanceof Error ? cause.message : 'Network error',
        requestUrl: url,
        cause,
      });
    }

    let body: unknown;
    try {
      body = text === '' ? undefined : JSON.parse(text);
    } catch {
      body = undefined;
    }
    if (!res.ok) {
      throw failureFromBody(res.status, body, parseRetryAfter(res.headers.get('retry-after')), url);
    }
    if (body === undefined) {
      throw new BearingInsiderError({
        status: res.status,
        code: 'invalid_response',
        message: 'The response was not valid JSON',
        requestUrl: url,
      });
    }
    return body as T;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

function retryable(error: BearingInsiderError): boolean {
  if (error.code === 'aborted') return false;
  if (error.status === 0) return error.code === 'network_error' || error.code === 'timeout';
  return RETRY_STATUSES.has(error.status);
}

export async function request<T>(
  cfg: HttpConfig,
  path: string,
  query: object | undefined,
  signal: AbortSignal | undefined,
): Promise<T> {
  const url = `${cfg.baseUrl}${path}${serializeQuery(query)}`;
  for (let n = 0; ; n++) {
    try {
      return await attempt<T>(cfg, url, signal);
    } catch (error) {
      if (!(error instanceof BearingInsiderError) || n >= cfg.maxRetries || !retryable(error))
        throw error;
      const delay = computeRetryDelay(n, error.retryAfter, cfg.retryDelayMs, cfg.random);
      try {
        await sleep(delay, signal);
      } catch (cause) {
        throw new BearingInsiderError({
          code: 'aborted',
          message: 'Request aborted',
          requestUrl: url,
          cause,
        });
      }
    }
  }
}
