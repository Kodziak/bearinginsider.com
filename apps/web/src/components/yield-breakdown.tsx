import type { VaultSummary, VaultYield } from '@/lib/data';
import { compareToBenchmark } from '@bearing/core/rates';
import { plain } from '@/components/vault/figure-source';
import { belowHighLong, pct } from '@/lib/format';
import { pp } from '@/lib/yield-sources';
import { PointsCalculator } from './points-calculator';
import { Card, CardHeader } from './ui';

const HATCH =
  'repeating-linear-gradient(135deg, var(--color-gold) 0 2px, var(--color-gold-soft) 2px 4px)';

type Segment = { key: string; share: number; kind: 'base' | 'incentive' | 'unsplit' };

function segmentsOf(y: VaultYield): Segment[] {
  const counted = y.incentives.filter((i) => i.inTotal && i.apy !== null && i.apy > 0);
  if (!y.incentivesTracked) return y.base === null ? [] : [{ key: 'base', share: 1, kind: 'base' }];
  if (y.total === null || y.total <= 0) return [];
  if (y.base === null) return [{ key: 'unsplit', share: 1, kind: 'unsplit' }];
  const out: Segment[] = [{ key: 'base', share: y.base / y.total, kind: 'base' }];
  for (const i of counted)
    out.push({ key: i.name, share: (i.apy ?? 0) / y.total, kind: 'incentive' });
  return out;
}

function labelOf(y: VaultYield): string {
  if (!y.incentivesTracked) return `Base ${pct(y.base)}. Incentives not tracked.`;
  const counted = y.incentives.filter((i) => i.inTotal && (i.apy ?? 0) > 0);
  if (y.base === null)
    return `Total ${pct(y.total)}. Split between base and incentives cannot be established.`;
  if (counted.length === 0) return `Total ${pct(y.total)}, all base yield.`;
  return `Total ${pct(y.total)}: base ${pct(y.base)}, ${counted
    .map((i) => `${i.name} ${pct(i.apy)} (${i.via ?? i.form})`)
    .join(', ')}.`;
}

/** Fixed-width stacked bar for table rows: base in ink, incentives hatched in gold. */
export function YieldBar({ y }: { y: VaultYield | null }) {
  if (!y) return <span className="block h-1.5 w-24" />;
  const segs = segmentsOf(y);
  const dashed = !y.incentivesTracked;
  return (
    <span
      role="img"
      aria-label={labelOf(y)}
      title={labelOf(y)}
      className={`flex h-1.5 w-24 overflow-hidden rounded-full ${
        dashed ? 'border border-dashed border-faint bg-surface' : 'bg-canvas'
      }`}
    >
      {segs.map((s) => (
        <span
          key={s.key}
          className={`h-full ${s.kind === 'base' ? 'bg-ink' : s.kind === 'unsplit' ? 'bg-s3' : ''}`}
          style={{
            width: `${Math.max(0, Math.min(1, s.share)) * 100}%`,
            ...(s.kind === 'incentive' ? { backgroundImage: HATCH } : null),
          }}
        />
      ))}
    </span>
  );
}

const FORM_LABEL = { points: 'Points', token: 'Token', unknown: 'Unknown form' } as const;

/** Detailed card for the vault page. */
export function YieldCard({
  y,
  belowHigh,
  tbill,
  usdProduct = false,
  block = null,
  headline = null,
  house = null,
}: {
  /** The page's one APY (the big number), so the Net APY row can never differ from it. */
  headline?: number | null;
  /**
   * Set when `y` is restated on the house APY and the provider reports another figure (stated once,
   * in the headline facts): the base row and the source then describe our own share-price reads.
   */
  house?: { days: number } | null;
  y: VaultYield | null;
  /** NAV more than 1% below its 90-day high: stated as a fact under the basis. */
  belowHigh?: VaultSummary['belowHigh'];
  /** 3-month T-bill as APY (ratio). Null or absent: no comparison row. */
  tbill?: { apy: number } | null;
  /** The product earns in USD. Others are not compared. */
  usdProduct?: boolean;
  /** Block the on-chain share price was read at (Avant on Ink). */
  block?: number | null;
}) {
  if (!y) {
    return (
      <Card className="p-4 sm:p-5 lg:p-7">
        <CardHeader title="Yield breakdown" subtitle="Base yield and incentives" />
        <p className="mt-4 text-[14px] text-muted">
          — No APY is available for this vault yet, so there is nothing to split.
        </p>
      </Card>
    );
  }
  const tracked = y.incentivesTracked;
  // The page's net APY is the base; a total above it gets its own name, not a second "Net APY".
  const withIncentives =
    tracked && y.base !== null && y.total !== null && y.total - y.base >= 0.00005;
  const cmp = tbill && usdProduct ? compareToBenchmark(y, tbill.apy, true) : null;
  // Facts about where the figures sit against the benchmark, no verdict wording.
  const cmpLabel = !cmp
    ? null
    : cmp.class === 'base-above'
      ? 'Base is above the 3M T-bill'
      : cmp.class === 'incentives-carry'
        ? 'Base is below the 3M T-bill, base plus counted incentives is above it'
        : cmp.class === 'below'
          ? 'Base and total are below the 3M T-bill'
          : cmp.class === 'total-above-unsplit'
            ? 'Total is above the 3M T-bill, split unknown'
            : cmp.class === 'total-below-unsplit'
              ? 'Total is below the 3M T-bill, split unknown'
              : null;
  const morpho = y.source === 'morpho-api' || y.source === 'morpho-onchain';
  const source = house
    ? `Own daily share-price reads, ${Math.round(house.days)}d`
    : y.source === 'morpho-api'
      ? `Morpho API`
      : y.source === 'morpho-onchain'
        ? `Own indexer · Morpho share price read on-chain, 30d`
        : y.source === 'kamino-api'
          ? `Kamino API · 30d tokens per share`
          : y.source === 'accountable-api'
            ? `Accountable API`
            : y.source === 'share-price-30d'
              ? `On-chain share price, 30d${block ? ` · block ${block.toLocaleString('en-US')}` : ''}`
              : y.source === 'lagoon-api'
                ? `Lagoon API · 30d performance rate`
                : y.source === 'euler-api'
                  ? `Euler API · current supply rate`
                  : y.source === 'upshift-api'
                    ? `Upshift API · realised APY`
                    : y.source === 'nest-api'
                      ? `Nest API · 30d share price on Plume`
                      : y.source === 'wildcat-onchain'
                        ? `Wildcat contracts · rate the borrower set, compounded`
                        : y.source === 'ember-api'
                          ? `Ember API · 30d share price`
                          : y.source === 'share-price-7d'
                            ? `On-chain (Ink) · 7d share price${block ? ` · block ${block.toLocaleString('en-US')}` : ''}`
                            : 'Own indexer · 30d NAV change';
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Yield breakdown"
        subtitle="Where the yield comes from, and what sits on top"
      />
      <div className="mt-5">
        <div className="[&>span]:h-2 [&>span]:w-full">
          <YieldBar y={y} />
        </div>
      </div>
      <dl className="mt-5 divide-y divide-rule border-y border-rule text-[14px]">
        <Row
          label={y.source === 'share-price-30d' && !house ? 'Base APY (net revenue)' : 'Base yield'}
          detail={
            y.base === null
              ? 'Cannot be separated from incentives for this vault'
              : house
                ? `Realised ${Math.round(house.days)}d share-price change, annualised, after fees`
                : morpho
                  ? 'Realized 30d, after fees'
                  : y.source === 'share-price-7d'
                    ? '7d share-price change, annualised'
                    : y.source === 'share-price-30d'
                      ? '30d on-chain share-price change, annualised'
                      : y.source === 'lagoon-api'
                        ? '30d performance rate Lagoon reports, annualised'
                        : y.source === 'euler-api'
                          ? 'Supply rate now, from the interest rate model, after the interest fee'
                          : y.source === 'upshift-api'
                            ? 'Realised APY Upshift states over its default window'
                            : y.source === 'wildcat-onchain'
                              ? 'Annual rate the borrower set, compounded per second. Stated, not earned'
                              : y.source === 'nest-api' || y.source === 'ember-api'
                                ? '30d share-price change, annualised, after fees'
                                : tracked
                                  ? 'Quoted rate after performance fee'
                                  : '30d NAV change, annualised'
          }
          value={y.base === null ? '—' : pct(y.base)}
        />
        {tracked ? (
          y.incentives.length === 0 ? (
            <Row
              label="Incentives"
              detail={
                morpho
                  ? 'No live Merkl campaign on this vault'
                  : y.source === 'euler-api'
                    ? 'No live lend-side campaign Euler lists for this vault'
                    : 'None reported'
              }
              value={pct(0)}
            />
          ) : (
            y.incentives.map((i) => (
              <Row
                key={`${i.form}-${i.name}`}
                label={`${i.name} · ${i.via ?? (i.unit === 'apr' ? 'Merkl reward' : FORM_LABEL[i.form].toLowerCase())}`}
                detail={plain(i.note ?? '')}
                value={i.amount ?? `${i.inTotal ? '+' : ''}${i.apy === null ? '—' : pct(i.apy)}`}
                muted={!i.inTotal}
                suffix={
                  i.amount
                    ? 'not in total'
                    : i.inTotal
                      ? i.unit === 'apr'
                        ? 'APR'
                        : undefined
                      : `${i.unit === 'apr' ? 'APR, ' : ''}not in total`
                }
              />
            ))
          )
        ) : (
          <Row
            label="Incentives"
            detail={
              morpho
                ? 'Merkl reward data is not current, so rewards are not counted'
                : y.source === 'nav-30d'
                  ? 'No Merkl campaign on this product. Other Midas programmes are not tracked'
                  : y.source === 'share-price-7d'
                    ? 'Rewards on this product are not tracked'
                    : y.source === 'euler-api'
                      ? 'Euler’s rewards data failed at this snapshot, so rewards are not counted'
                      : 'Rewards on this vault are not tracked'
            }
            value="—"
          />
        )}
        <Row
          label={withIncentives ? 'APY with incentives' : 'Net APY'}
          detail={
            !tracked
              ? 'Incentives are not tracked here, so the figure is the base yield'
              : house
                ? 'Base plus the incentives that count, a simple sum'
                : y.source === 'share-price-7d'
                  ? 'Base plus any reward APR; points not included'
                  : y.source === 'share-price-30d'
                    ? 'Base only; venue points are not included'
                    : y.source === 'lagoon-api'
                      ? 'Base plus native yield of the deposit asset; airdrops and incentives not included'
                      : y.source === 'euler-api'
                        ? 'Supply rate plus live reward APR and the deposit asset’s own yield; points not included'
                        : y.source === 'upshift-api'
                          ? 'Base only; campaign APY and rewards Upshift lists are not included'
                          : 'As reported, after incentives that count'
          }
          value={tracked ? (y.total === null ? '—' : pct(y.total)) : pct(headline ?? y.base)}
          suffix={tracked ? undefined : 'Base only, total not measured'}
          strong
        />
        {y.merkl && y.merkl.nativeApr !== null ? (
          <Row
            label="Merkl native APR"
            detail={`Merkl reports a native APR of ${pct(y.merkl.nativeApr)} for this opportunity. Its own estimate of the position’s yield, a second source next to our figures`}
            value={pct(y.merkl.nativeApr)}
            muted
            suffix="APR, not in total"
          />
        ) : null}
        {cmp && cmpLabel && tbill ? (
          <Row
            label="vs 3M T-bill"
            detail={`${cmpLabel}${cmp.reliesOnPoints ? ', relying on a points estimate' : ''}. T-bill ${pct(tbill.apy)} as APY.${
              tracked ? '' : ' Total not measured.'
            }`}
            value={
              cmp.baseSpread === null
                ? `Total ${pp(cmp.totalSpread)}`
                : `Base ${pp(cmp.baseSpread)}`
            }
            suffix={
              cmp.baseSpread !== null && cmp.totalSpread !== null
                ? `Total ${pp(cmp.totalSpread)}`
                : undefined
            }
          />
        ) : null}
      </dl>
      {y.incentives.some((i) => i.points) ? (
        <PointsCalculator
          rows={y.incentives.flatMap((i) =>
            i.points ? [{ label: `${i.name}, implied APY`, ...i.points }] : [],
          )}
        />
      ) : null}
      {house ? null : <p className="mt-4 text-[13px] text-muted">{y.basis}</p>}
      {belowHigh ? (
        <p className="mt-1 text-[13px] text-muted">{belowHighLong(belowHigh)}.</p>
      ) : null}
      <p className="mt-1 text-[13px] text-faint">
        {source}
        {y.merkl ? (
          <>
            {' · '}
            <a
              href={y.merkl.url}
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-rule underline-offset-2 hover:text-ink"
            >
              Merkl API
            </a>
          </>
        ) : null}
      </p>
    </Card>
  );
}

function Row({
  label,
  detail,
  value,
  strong,
  muted,
  suffix,
}: {
  label: string;
  detail: string;
  value: string;
  strong?: boolean;
  muted?: boolean;
  suffix?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-3">
      <div className="min-w-0">
        <dt className={`${strong ? 'font-medium' : ''} ${muted ? 'text-muted' : 'text-ink'}`}>
          {label}
        </dt>
        {detail ? <dd className="mt-0.5 text-[13px] text-muted">{detail}</dd> : null}
      </div>
      <div className="max-w-[45%] shrink-0 text-right break-words sm:max-w-none">
        <span className={`font-mono tabular-nums ${muted ? 'text-muted' : 'text-ink'}`}>
          {value}
        </span>
        {suffix ? <div className="text-[12px] text-faint">{suffix}</div> : null}
      </div>
    </div>
  );
}
