import { getProductFacts } from '@/lib/facts';
import { getVaultDetail } from '@/lib/vault';
import { guardQuery } from '@/lib/api/guards';
import { handle, notFound, ok, options } from '@/lib/api/http';
import { vaultDetailLicensed } from '@/lib/api/vault-detail';
import { metaFor } from '@/lib/api/licensing';
import { oldestHead, vaultSourceLine } from '@/lib/api/vaults';
import { getUniverse } from '@/lib/data';

export const OPTIONS = options;

export function GET(req: Request, ctx: RouteContext<'/api/v1/vaults/[slug]'>) {
  return handle(req, 'heavy', async () => {
    guardQuery(req);
    const { slug } = await ctx.params;
    const [d, facts, u] = await Promise.all([
      getVaultDetail(slug),
      getProductFacts(slug),
      getUniverse(),
    ]);
    if (!d) throw notFound(`No tracked vault with slug "${slug}".`);
    const l = vaultDetailLicensed(d, facts);
    return ok(l.dto, {
      source: vaultSourceLine(),
      ...metaFor([{ sources: l.dto.sources, gated: l.gated }]),
      asOf: u.updatedAt,
      anchor: 'vault',
      onChainAsOf: oldestHead(u.heads),
    });
  });
}
