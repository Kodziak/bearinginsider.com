import { OG_SIZE, OG_TYPE, ogAsOf, ogCard, ogProduct } from '@/lib/og';
import { CATEGORY_LABEL, signed } from '@/lib/format';
import { EXIT_LABEL } from '@/lib/filters';
import { getVaultSeo } from '@/lib/seo-data';
import { SITE_TAGLINE } from '@/lib/site';
import { getTerms } from '@/lib/terms';
import { getUniverse } from '@/lib/data';
import { windowOf } from '@/lib/vault-position';
import { SOURCE_LABEL } from '@bearing/core';

export const alt = 'Net APY against the 3-month T-bill, TVL and exit terms, with source and as-of';
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = await getVaultSeo(slug).catch(() => null);
  if (!s)
    return ogCard({
      title: 'Every yield,',
      accent: 'with its',
      tail: 'source.',
      subtitle: SITE_TAGLINE,
    });
  const terms = await getUniverse()
    .then((u) => getTerms(u))
    .catch(() => null);
  const exit = terms?.[slug]?.exit;
  const { v } = s;
  const spread =
    s.spreadPp === null
      ? undefined
      : `${signed(s.spreadPp, 2, ' pp')} ${s.spreadPp >= 0 ? 'over' : 'under'} 3M T-bill`;
  // A house APY from our own daily share-price reads (Euler, Accountable, Upshift) names those
  // reads; the date is the end of the APY window, never newer than the figure.
  const house = v.houseApy ?? null;
  const source =
    house && (v.euler || v.accountable || v.upshift)
      ? 'Own on-chain share-price reads'
      : SOURCE_LABEL[v.dataSource];
  const asOf = house
    ? new Date(Math.min(house.toT, Date.parse(s.updatedAt))).toISOString()
    : s.updatedAt;
  const rows = [
    { k: 'TVL', v: s.tvl ?? '—' },
    exit && exit !== 'unknown' ? { k: 'Exit', v: EXIT_LABEL[exit] } : null,
    v.curator && v.curator !== s.providerName ? { k: 'Curator', v: v.curator } : null,
  ].filter((r): r is { k: string; v: string } => !!r);
  return ogProduct({
    kicker: [s.providerName, s.chains, CATEGORY_LABEL[v.category]].filter(Boolean).join(' · '),
    name: v.name,
    headline: {
      label: `Net APY, ${/(\d+d)/.exec(windowOf(v))?.[1] ?? 'now'}`,
      value: s.apy ?? '—',
      note: spread,
      noteUp: (s.spreadPp ?? 0) >= 0,
    },
    spark: v.spark,
    rows: rows.slice(0, 3),
    source: `${source} · as of ${ogAsOf(asOf)}`,
  });
}
