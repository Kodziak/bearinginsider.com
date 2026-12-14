import { HISTORY_MAX_DAYS, MAX_QUERY_BYTES, queryTooLong, resolveRange } from '@bearing/core/api';
import { ApiError } from './http';

/** Time to ISO. Takes an ISO or other date string or epoch ms; null for anything else. */
export function toIso(v: string | number | Date | null | undefined): string | null {
  if (v === null || v === undefined || v === '') return null;
  const ms = v instanceof Date ? v.getTime() : typeof v === 'number' ? v : Date.parse(v);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/** Midnight UTC of a YYYY-MM-DD day, as an instant: the as-of of a day-based series. */
export const dayToIso = (day: string | null | undefined): string | null =>
  day ? toIso(`${day}T00:00:00Z`) : null;

/** Refuses a query string over the cap with 414. Call it first inside every route. */
export function guardQuery(req: Request): void {
  if (queryTooLong(new URL(req.url).search, MAX_QUERY_BYTES)) {
    throw new ApiError(
      414,
      'uri_too_long',
      `The query string is longer than ${MAX_QUERY_BYTES} bytes.`,
    );
  }
}

/** The window of a history call, or a 400 when it is longer than the cap. */
export function historyWindow(q: { from?: number | undefined; to?: number | undefined }) {
  const r = resolveRange(q, Date.now());
  if (!r.ok) {
    throw new ApiError(400, 'invalid_request', r.message, [{ param: 'from', message: r.message }]);
  }
  return { from: r.from, to: r.to, days: HISTORY_MAX_DAYS };
}

/** Accepts chainId:address and chainId-address; the internal and page id is the dashed one. */
export const internalId = (id: string): string => id.toLowerCase().replace(/^(\d+):/, '$1-');
/** The id the API shows: chainId:address. */
export const apiId = (internalId: string): string => internalId.replace(/^(\d+)-/, '$1:');
