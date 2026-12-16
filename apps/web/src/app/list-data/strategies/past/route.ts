import { isPastKey, MAX_PAST_KEYS } from '@/lib/strategy/past';
import { getPast } from '@/lib/strategy/past.server';

export const dynamic = 'force-dynamic';

// Asked with POST and never cached: which places a plan uses stays out of addresses and logs.
const HEADERS = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' };
const no = (error: string, status: number) =>
  Response.json({ error }, { status, headers: HEADERS });

/** Stored rates of the places in a plan, for /strategies. Body: an array of series keys (past.ts). Not part of the public API. */
export async function POST(req: Request) {
  const text = await req.text();
  let keys: unknown;
  try {
    keys = text.length < 20_000 ? JSON.parse(text) : null;
  } catch {
    keys = null;
  }
  if (
    !Array.isArray(keys) ||
    keys.length > MAX_PAST_KEYS ||
    !keys.every((k): k is string => typeof k === 'string' && isPastKey(k))
  )
    return no('Unknown series', 400);
  try {
    return Response.json(await getPast([...new Set(keys)]), { headers: HEADERS });
  } catch (e) {
    console.error('strategy past rates', e);
    return no('The stored rates could not be read', 503);
  }
}
