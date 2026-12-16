import { LIST_HEADERS } from '@/lib/list-data';
import { getStrategyCatalog } from '@/lib/strategy/catalog.server';

export const dynamic = 'force-dynamic';

/** Places, borrow pairs, loops and prices for /strategies, for the browser. Not part of the public API. */
export async function GET() {
  return Response.json(await getStrategyCatalog(), { headers: LIST_HEADERS });
}
