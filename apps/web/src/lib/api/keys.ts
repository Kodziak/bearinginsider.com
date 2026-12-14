import type { KvLike } from './limits';

export interface KeyRecord {
  name: string;
  tier: 'free';
  revoked?: boolean;
}

export const KEY_PREFIX = 'apikey:';

/** SHA-256 hex of the raw key. Only the hash is ever stored or used as a limiter id. */
export async function hashKey(key: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The key from `x-api-key`, else `?key=`. Null when none is sent. */
export function extractKey(req: Request): string | null {
  const h = req.headers.get('x-api-key')?.trim();
  if (h) return h;
  const q = new URL(req.url).searchParams.get('key')?.trim();
  return q || null;
}

export type KeyCheck =
  { kind: 'none' } | { kind: 'valid'; hash: string; name: string } | { kind: 'invalid' };

/** Looks the key up in KV. A key sent while KV is missing is invalid: it cannot be verified. */
export async function checkKey(kv: KvLike | undefined, key: string | null): Promise<KeyCheck> {
  if (!key) return { kind: 'none' };
  if (!kv || key.length > 200) return { kind: 'invalid' };
  const hash = await hashKey(key);
  let raw: string | null;
  try {
    raw = await kv.get(KEY_PREFIX + hash);
  } catch (e) {
    console.error('key lookup failed', e);
    return { kind: 'invalid' };
  }
  if (!raw) return { kind: 'invalid' };
  try {
    const rec = JSON.parse(raw) as Partial<KeyRecord>;
    if (rec.revoked || typeof rec.name !== 'string') return { kind: 'invalid' };
    return { kind: 'valid', hash, name: rec.name };
  } catch {
    return { kind: 'invalid' };
  }
}
