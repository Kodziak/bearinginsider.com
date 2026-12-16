import { LIST_HEADERS } from '@/lib/list-data';
import { getEquityList } from '@/lib/equities-rows.server';

export const dynamic = 'force-dynamic';

/** Every row of /equities, for the browser (lib/use-rest.ts). Not part of the public API. */
export async function GET() {
  return Response.json((await getEquityList()).pack(), { headers: LIST_HEADERS });
}
