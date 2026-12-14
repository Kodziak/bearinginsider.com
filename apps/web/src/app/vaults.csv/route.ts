import { getUniverse } from '@/lib/data';
import { TVL_FLOOR_USD } from '@/lib/floor';
import { getTerms } from '@/lib/terms';

const esc = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

/** Facts only, with their source, so an export never loses provenance. */
export async function GET() {
  const u = await getUniverse();
  const terms = await getTerms(u);
  const header = [
    'slug',
    'name',
    'provider',
    'curator',
    'category',
    'chains',
    'denomination',
    'tvl_usd',
    // true when the product is on the /vaults list by default: TVL unknown or at least $100K.
    'listed',
    'net_apy',
    'apy_source',
    'capacity_used',
    'net_flows_30d_usd',
    'data_source',
    'backfill_progress',
    'exit',
    'exit_basis',
    'access',
    'access_basis',
    'status',
    'status_basis',
    'generated_at',
  ];
  const lines = u.vaults.map((v) =>
    [
      v.slug,
      v.name,
      v.provider,
      v.curator,
      v.category,
      v.chains.join('|'),
      v.denomination,
      v.tvlUsd?.toFixed(0),
      v.tvlUsd === null || v.tvlUsd >= TVL_FLOOR_USD ? 'true' : 'false',
      v.netApy?.toFixed(6),
      v.apySource,
      v.capacityUsed?.toFixed(4),
      v.netFlows30dUsd?.toFixed(0),
      v.dataSource,
      v.coverage.progress.toFixed(4),
      terms[v.slug]?.exit,
      terms[v.slug]?.exitBasis,
      terms[v.slug]?.access,
      terms[v.slug]?.accessBasis,
      terms[v.slug]?.status,
      terms[v.slug]?.statusBasis,
      u.updatedAt,
    ]
      .map(esc)
      .join(','),
  );
  return new Response([header.join(','), ...lines].join('\n'), {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="bearinginsider-vaults-${u.updatedAt.slice(0, 10)}.csv"`,
    },
  });
}
