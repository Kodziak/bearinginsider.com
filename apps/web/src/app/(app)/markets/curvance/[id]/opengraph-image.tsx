import { fmtApy } from '@/components/markets/format';
import { getCurvanceRow } from '@/lib/curvance';
import { chainLabel, pct, usd } from '@/lib/format';
import { OG_SIZE, OG_TYPE, ogAsOf, ogProduct } from '@/lib/og';
import { homeOg } from '@/lib/og-pages';

export const alt =
  'A Curvance lending market: supply APY, borrow APY, utilization and supplied amount, with source and date';
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const hit = await getCurvanceRow(id);
    if (!hit) return homeOg();
    const { row: r, data } = hit;
    const t = r.token;
    const shown = !r.small && r.state !== 'paused' && r.state !== 'matured';
    return await ogProduct({
      kicker: `Curvance · ${chainLabel(r.chainId)} · Lending`,
      name: `${r.label} market`.replaceAll('₮', 'T'),
      headline: { label: 'Supply APY', value: shown ? fmtApy(t.supplyApy) : '—' },
      rows: [
        { k: 'Borrow APY', v: shown ? fmtApy(t.borrowApy) : '—' },
        { k: 'Utilization', v: t.utilization === null ? '—' : pct(t.utilization, 1) },
        { k: 'Supplied', v: r.suppliedUsd === null ? '—' : usd(r.suppliedUsd) },
      ],
      source: `On-chain, block ${data.blockNumber} · as of ${ogAsOf(new Date(data.blockTimestamp * 1000).toISOString())}`,
    });
  } catch {
    return homeOg();
  }
}
