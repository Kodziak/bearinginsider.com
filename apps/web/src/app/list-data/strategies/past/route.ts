import { LIST_HEADERS } from '@/lib/list-data';
import { isPastKey, MAX_PAST_KEYS } from '@/lib/strategy/past';
import { getPast } from '@/lib/strategy/past.server';

export const dynamic = 'force-dynamic';

/** Stored rates of the places in a plan (`?k=` once per series), for /strategies. Not part of the public API. */
export async function GET(req: Request) {
  const keys = [...new Set(new URL(req.url).searchParams.getAll('k'))];
  if (keys.length > MAX_PAST_KEYS || !keys.every(isPastKey))
    return Response.json({ error: 'Unknown series' }, { status: 400, headers: LIST_HEADERS });
  return Response.json(await getPast(keys), { headers: LIST_HEADERS });
}
