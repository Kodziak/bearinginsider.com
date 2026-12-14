import { CORS, handle } from '@/lib/api/http';
import { guardQuery } from '@/lib/api/guards';
import { OPENAPI } from '@/lib/api/openapi';

export { options as OPTIONS } from '@/lib/api/http';

/** Static document: cache for an hour at the edge. */
export function GET(req: Request) {
  return handle(req, 'standard', async () => {
    guardQuery(req);
    return Response.json(OPENAPI, {
      headers: { ...CORS, 'cache-control': 'public, max-age=300, s-maxage=3600' },
    });
  });
}
