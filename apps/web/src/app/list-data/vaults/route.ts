import { pickFilters } from '@/lib/filters';
import { LIST_HEADERS } from '@/lib/list-data';
import { loadVaultList } from '@/lib/vault-list.server';

export const dynamic = 'force-dynamic';

/** Every row of /vaults for the filters in the query, for the browser (lib/use-rest.ts). */
export async function GET(req: Request) {
  const params = pickFilters(Object.fromEntries(new URL(req.url).searchParams));
  return Response.json(await loadVaultList(params), { headers: LIST_HEADERS });
}
