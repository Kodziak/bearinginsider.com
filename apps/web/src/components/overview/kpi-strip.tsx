import type { ReactNode } from 'react';
import { Ph } from '@/components/landing/placeholder';
import { MetricLabel } from '@/components/metric-label';
import { RollNumber } from '@/components/roll-number';
import type { Universe } from '@/lib/data';
import { TVL_FLOOR_USD } from '@/lib/data';
import { date, pct, signedUsd, usd } from '@/lib/format';
import { netFlows, totals, trackedTvl, unmeasuredReasons } from '@/lib/overview';

const list = (xs: string[]) =>
  xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;

export function Kpi({
  label,
  value,
  note,
  tone = 'plain',
  title,
  roll,
  ph = false,
}: {
  label: ReactNode;
  value: string;
  note: string;
  tone?: 'plain' | 'stale';
  title?: string;
  /** Roll the digits in on load, starting after this many ms. */
  roll?: number;
  /** Loading: value and note are placeholders (same words, painted as a pulse). */
  ph?: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col" title={title}>
      <div className="text-[14px] text-muted xl:min-h-[42px]">{label}</div>
      <div className="mt-2 text-[28px] leading-none font-medium tracking-[-0.02em] text-ink tabular-nums sm:text-[30px] lg:text-[32px]">
        {ph ? (
          <Ph>{value}</Ph>
        ) : roll === undefined ? (
          value
        ) : (
          <RollNumber value={value} delay={roll} />
        )}
      </div>
      <div
        className={`mt-2.5 text-[13px] leading-snug ${tone === 'stale' ? 'text-stale' : 'text-muted'}`}
      >
        {ph ? <Ph>{note}</Ph> : note}
      </div>
    </div>
  );
}

const GRID =
  'grid grid-cols-2 gap-x-6 gap-y-6 md:grid-cols-3 xl:grid-cols-6 xl:gap-y-0 xl:[&>*+*]:border-l xl:[&>*+*]:border-rule xl:[&>*+*]:pl-6';
/** Four figures: two columns on phones, one row from md. */
export const LEAN_GRID =
  'grid grid-cols-2 gap-x-6 gap-y-6 md:grid-cols-4 md:gap-y-0 md:[&>*+*]:border-l md:[&>*+*]:border-rule md:[&>*+*]:pl-6';

/** Loading stand-in: real labels, typical-length placeholders, so it wraps like the loaded strip. */
export function KpiStripSkeleton() {
  return (
    <div className={GRID}>
      <Kpi
        ph
        label={<MetricLabel id="tvl">Vault TVL</MetricLabel>}
        value="$000.00M"
        note="All 00 measured"
      />
      <Kpi ph label="Lending market supply" value="$000.0M" note="Tydro, on Ink" />
      <Kpi
        ph
        label={<MetricLabel id="listed-products">Vaults & products listed</MetricLabel>}
        value="00"
        note="of 00 tracked, $100K floor"
      />
      <Kpi ph label={<MetricLabel id="median-net-apy" />} value="0.00%" note="TVL-weighted 0.00%" />
      <Kpi
        ph
        label={<MetricLabel id="tbill-3m">3M T-bill</MetricLabel>}
        value="0.00%"
        note="US Treasury, as of Dec 00"
      />
      <Kpi
        ph
        label={<MetricLabel id="net-flows-30d">30-day net flows (Midas)</MetricLabel>}
        value="+$00.0M"
        note="00 products with flow data"
      />
    </div>
  );
}

/** What each headline figure includes. Shared with the loading state so the card height holds. */
export const KPI_FOOTNOTE =
  'Vault TVL is the TVL of vaults and tokenized products. Lending market supply is the total supplied to the Tydro lending market on Ink, which is not a product, so it is never added to vault TVL.';

/** No deltas: history is gated, so a change figure would be a guess. Sits inside a Card. */
export function KpiStrip({
  u,
  tbillApy,
  tbillDate,
  animate = false,
  lean = false,
}: {
  u: Universe;
  tbillApy: number | null;
  tbillDate: string | null;
  /** Roll the headline digits in on load. */
  animate?: boolean;
  /** Overview: vault TVL, listings, median APY and the T-bill only, no footnote. */
  lean?: boolean;
}) {
  const roll = (n: number) => (animate ? n * 80 : undefined);
  const t = totals(u);
  const tracked = trackedTvl(u);
  const flows = netFlows(u);
  const lendingAsOf = u.aave?.fetchedAt ? date(u.aave.fetchedAt, { year: undefined }) : null;
  return (
    <>
      <div className={lean ? LEAN_GRID : GRID}>
        <Kpi
          label={<MetricLabel id="tvl">Vault TVL</MetricLabel>}
          value={usd(tracked.products)}
          roll={roll(0)}
          note={`${t.products - t.unmeasured} of ${t.products} products measured`}
          title={`TVL of vaults and tokenized products, without lending-market supply.${
            t.unmeasured
              ? ` ${t.unmeasured} of ${t.products} products have no TVL (${unmeasuredReasons(t.unmeasuredBy)}).`
              : ''
          }`}
        />
        {lean ? null : (
          <Kpi
            label="Lending market supply"
            value={tracked.tydro > 0 ? usd(tracked.tydro) : '—'}
            roll={tracked.tydro > 0 ? roll(1) : undefined}
            note={lendingAsOf ? `Tydro on Ink, as of ${lendingAsOf}` : 'Tydro on Ink'}
            title="Total supplied to the Tydro lending market, all reserves at oracle prices. It is lending supply, not the TVL of a product."
          />
        )}
        <Kpi
          label={<MetricLabel id="listed-products">Vaults & products listed</MetricLabel>}
          value={String(t.listed)}
          roll={roll(2)}
          note={`of ${t.products} tracked, ${usd(TVL_FLOOR_USD)} floor`}
          title={`Listings need ${usd(TVL_FLOOR_USD)} TVL`}
        />
        <Kpi
          label={<MetricLabel id="median-net-apy" />}
          value={pct(t.medianApy)}
          roll={roll(3)}
          note={`TVL-weighted ${pct(t.weightedApy)} · ${t.apyCount} of ${t.aboveFloor} products`}
          title={`Median of the ${t.apyCount} ranked products with a measured TVL of at least ${usd(TVL_FLOOR_USD)} and a net APY; the weighted figure weights the same products by TVL, so large products count more. Net APY is not one definition: 30-day realised for Midas and Morpho, API-reported for Accountable, spot for Euler, 7-day for Avant. Products with no TVL, no APY or an excluded listing are not in either.`}
        />
        <Kpi
          label={<MetricLabel id="tbill-3m">3M T-bill</MetricLabel>}
          value={tbillApy === null ? '—' : pct(tbillApy)}
          roll={roll(4)}
          note={tbillDate ? `US Treasury, as of ${tbillDate}` : 'US Treasury, daily'}
        />
        {lean ? null : (
          <Kpi
            label={
              <MetricLabel id="net-flows-30d">
                30-day net flows{flows.providers.length ? ` (${list(flows.providers)})` : ''}
              </MetricLabel>
            }
            value={flows.products ? signedUsd(flows.total) : '—'}
            roll={roll(5)}
            note={
              flows.products ? `${flows.products} products with flow data` : 'Waiting for backfill'
            }
            title={`Minted minus burned tokens over 30 days at each day's NAV. Only ${flows.providers.length ? list(flows.providers) : 'Midas'} products report it; Accountable flows are on the vault pages in the vault's own asset.`}
          />
        )}
      </div>
      {lean ? null : <p className="mt-4 text-[13px] leading-relaxed text-faint">{KPI_FOOTNOTE}</p>}
    </>
  );
}
