import { fixedRateId, fixedRateRows } from '@/lib/fixed-rates';
import { getPendleSnapshot } from '@/lib/fixed-rates.server';
import { chainLabel, date, pct, usd } from '@/lib/format';
import { OG_SIZE, OG_TYPE, ogAsOf, ogProduct } from '@/lib/og';
import { homeOg } from '@/lib/og-pages';

export const alt =
  'A Pendle principal token: fixed rate to expiry, expiry and pool liquidity, with source and date';
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const found = await getPendleSnapshot();
    const r = found
      ? fixedRateRows(found.snapshot, null, new Map()).find(
          (x) => fixedRateId(x.market) === id.toLowerCase(),
        )
      : null;
    if (!r) return homeOg();
    return await ogProduct({
      kicker: `Pendle · ${chainLabel(r.chainId)} · Fixed rate`,
      name: (r.market.ptSymbol ?? 'Principal token').replaceAll('₮', 'T'),
      headline: { label: 'Fixed rate to expiry', value: pct(r.fixedRate) },
      rows: [
        { k: 'Expiry', v: date(r.expiryIso, { year: 'numeric' }) },
        { k: 'Redeems in', v: r.assetSymbol.replaceAll('₮', 'T') },
        { k: 'Pool liquidity', v: usd(r.liquidityUsd) },
      ],
      source: `On-chain · as of ${ogAsOf(r.liquidityAt)}`,
    });
  } catch {
    return homeOg();
  }
}
