/**
 * A value shared by every Worker isolate in one Cloudflare location, through the Cache API.
 * A fresh isolate reads the last loaded universe here (tens of ms) instead of rebuilding it from
 * the database (1 to 3 s). Keys carry the build stamp, so a deploy never reads an older shape.
 * Outside Workers (next dev, tests) there is no `caches.default` and every call is a miss.
 */

const TAG = '\u0000t';
const BUILD = process.env.BEARING_BUILD ?? 'dev';
const ORIGIN = 'https://bearinginsider.com/__shared';

/** JSON that keeps Date, Map, Set, NaN and ±Infinity. */
export function encode(value: unknown): string {
  return JSON.stringify(value, function (this: Record<string, unknown>, key, x: unknown) {
    const raw = this[key];
    if (raw instanceof Date) return { [TAG]: 'd', v: raw.toISOString() };
    if (typeof raw === 'number' && !Number.isFinite(raw)) return { [TAG]: 'n', v: String(raw) };
    if (raw instanceof Map) return { [TAG]: 'm', v: [...raw] };
    if (raw instanceof Set) return { [TAG]: 's', v: [...raw] };
    return x;
  });
}

export function decode<T>(text: string): T {
  return JSON.parse(text, (_key, x: unknown) => {
    if (!x || typeof x !== 'object' || !(TAG in x)) return x;
    const o = x as { [TAG]: string; v: unknown };
    switch (o[TAG]) {
      case 'd':
        return new Date(o.v as string);
      case 'n':
        return Number(o.v);
      case 'm':
        return new Map(o.v as [unknown, unknown][]);
      case 's':
        return new Set(o.v as unknown[]);
      default:
        return x;
    }
  }) as T;
}

const store = (): Cache | null =>
  (globalThis as { caches?: { default?: Cache } }).caches?.default ?? null;

const url = (key: string) => `${ORIGIN}/${BUILD}/${encodeURIComponent(key)}`;

/** The stored value and when it was loaded, or null. Never throws. */
export async function readShared<T>(key: string): Promise<{ at: number; value: T } | null> {
  const c = store();
  if (!c) return null;
  try {
    const res = await c.match(url(key));
    if (!res) return null;
    const at = Number(res.headers.get('x-loaded-at'));
    if (!Number.isFinite(at)) return null;
    return { at, value: decode<T>(await res.text()) };
  } catch {
    return null;
  }
}

/** Stores a value for other isolates. Never throws. */
export async function writeShared(key: string, at: number, value: unknown): Promise<void> {
  const c = store();
  if (!c) return;
  try {
    await c.put(
      url(key),
      new Response(encode(value), {
        headers: {
          'content-type': 'application/json',
          'cache-control': 'public, max-age=3600',
          'x-loaded-at': String(at),
        },
      }),
    );
  } catch {
    // A failed write only means the next cold isolate loads from the database.
  }
}
