import type { ReactNode } from 'react';
import { Ph } from '@/components/landing/placeholder';
import { HoverTip } from '@/components/hover-tip';
import { MetricLabel } from '@/components/metric-label';
import { RollNumber } from '@/components/roll-number';
import { asOfLabel, isStale, oldest } from '@/lib/as-of';
import type { Universe } from '@/lib/data';
import { TVL_FLOOR_USD } from '@/lib/data';
import { chainLabel, pct, signedUsd, usd } from '@/lib/format';
import { HOUSE_STALE_MS } from '@/lib/house-apy';
import { lendingSupply, netFlows, totals, trackedTvl, unmeasuredReasons } from '@/lib/overview';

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
      <Kpi
        ph
        label={<HouseMedianLabel />}
        value="0.00%"
        note="TVL-weighted 0.00% · 000 of 000 products, as of Dec 00, 0000"
      />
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

/** "Median 30-day APY" with its definition, styled like a MetricLabel. */
export function HouseMedianLabel() {
  return (
    <HoverTip
      buttonClassName="underline decoration-s3 decoration-dotted underline-offset-4 transition-colors duration-150 hover:decoration-faint"
      trigger="Median 30-day APY"
      content="The middle 30-day APY among listed products with a measured TVL and a 30-day APY: the realised change of each product’s own share price or NAV over about 30 days, after fees, rewards not included. Products with only a provider-reported figure are left out."
    />
  );
}

/** Past this age an as-of date shows in the stale tone. */
const STALE_MS = 24 * 3_600_000;

/** What each headline figure includes. Shared with the loading state so the card height holds. */
export const KPI_FOOTNOTE =
  'Vault TVL is the TVL of vaults and tokenized products. Lending market supply is the total supplied to the Tydro lending market on Ink, which is not a product, so it is never added to vault TVL.';

/** The footnote once lending supply sums more than Tydro: names what is summed. */
const lendingFootnote = (names: string) =>
  `Vault TVL is the TVL of vaults and tokenized products. Lending market supply is the total supplied to the lending markets we read (${names}), which are not products, so it is never added to vault TVL.`;

/** "Tydro, Aave v3 Core and SparkLend". */
const joinNames = (xs: string[]) =>
  xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;

/** No deltas: history is gated, so a change figure would be a guess. Sits inside a Card. */
export function KpiStrip({
  u,
  tbillApy,
  tbillDate,
  animate = false,
  lean = false,
  compound = null,
  curvance = null,
}: {
  u: Universe;
  tbillApy: number | null;
  tbillDate: string | null;
  /** Roll the headline digits in on load. */
  animate?: boolean;
  /** Overview: vault TVL, listings, median APY and the T-bill only, no footnote. */
  lean?: boolean;
  /** Compound v3 markets (getCompound()), added to lending market supply when given. */
  compound?: Parameters<typeof lendingSupply>[1];
  /** Curvance (getCurvance()): deposits in markets that are not paused. */
  curvance?: Parameters<typeof lendingSupply>[2];
}) {
  const roll = (n: number) => (animate ? n * 80 : undefined);
  const t = totals(u);
  const tracked = trackedTvl(u);
  const flows = netFlows(u);
  const lendingAsOf = u.aave?.fetchedAt ? asOfLabel(u.aave.fetchedAt) : null;
  // More than Tydro once the other pools (or Compound) are read: the figure names what it sums.
  const lending = lendingSupply(u, compound, curvance);
  const lendingMany = lending.parts.some((p) => p.name !== 'Tydro');
  const lendingNames = joinNames([...new Set(lending.parts.map((p) => p.name))]);
  // A figure is as old as its oldest input: the oldest read behind any measured product's TVL
  // (Morpho TVL uses the snapshot's USD prices, which can be older than its on-chain amounts).
  const tvlAsOf = oldest(...u.vaults.filter((v) => v.tvlUsd !== null).map((v) => v.asOf));
  const tvlStale = isStale(tvlAsOf, u.now, STALE_MS);
  const houseStale = isStale(t.houseAsOf, u.now, HOUSE_STALE_MS);
  const under = t.products - t.listed;
  return (
    <>
      <div className={lean ? LEAN_GRID : GRID}>
        <Kpi
          label={<MetricLabel id="tvl">Vault TVL</MetricLabel>}
          value={usd(tracked.products)}
          roll={roll(0)}
          note={`${t.products - t.unmeasured} of ${t.products} products measured${tvlAsOf ? `, as of ${asOfLabel(tvlAsOf)}` : ''}`}
          tone={tvlStale ? 'stale' : 'plain'}
          title={`TVL of every tracked product with a measured TVL, ${under} under ${usd(TVL_FLOOR_USD)} included, without lending-market supply.${
            t.unmeasured
              ? ` ${t.unmeasured} of ${t.products} products have no TVL (${unmeasuredReasons(t.unmeasuredBy)}).`
              : ''
          }${tvlAsOf ? ` Dated by its oldest input, ${asOfLabel(tvlAsOf)}${tvlStale ? ': older than a day, not refreshed since' : ''}.` : ''}`}
        />
        {lean ? null : lendingMany ? (
          <Kpi
            label="Lending market supply"
            value={usd(lending.total)}
            roll={roll(1)}
            note={`${lendingNames}${lending.asOf ? `, as of ${asOfLabel(lending.asOf)}` : ''}`}
            tone={isStale(lending.asOf, u.now, STALE_MS) ? 'stale' : 'plain'}
            title={`Total supplied to the lending markets we read, all reserves at each market's own prices: ${lending.parts
              .map((p) => `${p.name} on ${chainLabel(p.chainId)} ${usd(p.suppliedUsd)}`)
              .join(
                ', ',
              )}. It is lending supply, not the TVL of a product.${curvance ? ' Curvance counts deposits in lend tokens of markets that are not paused, not collateral-only tokens; its Earn vault’s deposits are inside it and also in Vault TVL.' : ''} Dated by its oldest input.`}
          />
        ) : (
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
          note={`of ${t.products} tracked; ${under} under ${usd(TVL_FLOOR_USD)} are not listed`}
          title={`${t.listed} listed = ${t.aboveFloor} with a measured TVL of ${usd(TVL_FLOOR_USD)} or more${t.listed - t.aboveFloor ? ` + ${t.listed - t.aboveFloor} not measured yet` : ''}. ${under} more have a measured TVL under ${usd(TVL_FLOOR_USD)}.`}
        />
        <Kpi
          label={<HouseMedianLabel />}
          value={pct(t.houseMedianApy)}
          roll={roll(3)}
          tone={houseStale ? 'stale' : 'plain'}
          note={`TVL-weighted ${pct(t.houseWeightedApy)} · ${t.houseApyCount} of ${t.aboveFloor} products${t.houseAsOf ? `, as of ${asOfLabel(t.houseAsOf)}` : ''}`}
          title={`Median of the ${t.houseApyCount} products with a measured TVL of at least ${usd(TVL_FLOOR_USD)} and a 30-day APY: the realised change of the product’s own share price or NAV over about 30 days, after fees, rewards not included. One method for every product. The other ${t.aboveFloor - t.houseApyCount} of the ${t.aboveFloor} have no such series or only a figure their provider reports (a spot rate, a 7-day window, or as stated), which is not comparable, so they are left out. The weighted figure weights the same products by TVL. Dated by the oldest window end behind it.`}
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
      {lean ? null : (
        <p className="mt-4 text-[13px] leading-relaxed text-faint">
          {lendingMany ? lendingFootnote(lendingNames) : KPI_FOOTNOTE}
        </p>
      )}
    </>
  );
}
