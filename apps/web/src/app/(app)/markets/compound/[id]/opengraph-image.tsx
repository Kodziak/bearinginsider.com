import { fmtApy } from '@/components/markets/format';
import { getComet } from '@/lib/compound';
import { chainLabel, pct, usd } from '@/lib/format';
import { OG_SIZE, OG_TYPE, ogAsOf, ogProduct } from '@/lib/og';
import { homeOg } from '@/lib/og-pages';

export const alt =
  'A Compound v3 market: supply APY, borrow APY, utilization and supplied amount, with source and date';
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const hit = await getComet(id);
    if (!hit) return homeOg();
    const m = hit.market;
    return await ogProduct({
      kicker: `Compound v3 · ${chainLabel(m.chainId)} · Lending`,
      name: `${m.label} market`.replaceAll('₮', 'T'),
      headline: { label: 'Supply APY', value: m.small ? '—' : fmtApy(m.supplyApy) },
      rows: [
        { k: 'Borrow APY', v: m.small ? '—' : fmtApy(m.borrowApy) },
        { k: 'Utilization', v: pct(m.utilization, 1) },
        { k: 'Supplied', v: m.totalSuppliedUsd === null ? '—' : usd(m.totalSuppliedUsd) },
      ],
      source: `On-chain, block ${m.blockNumber} · as of ${ogAsOf(new Date(m.blockTimestamp * 1000).toISOString())}`,
    });
  } catch {
    return homeOg();
  }
}
