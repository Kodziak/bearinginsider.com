import { APY_WINDOW_GAP, ApyInfo, apyWindowGap } from '@/components/apy-windows';
import type { VaultSummary } from '@/lib/data';
import { date, num, pct } from '@/lib/format';
import { onHeadline, type Position } from '@/lib/vault-position';
import { pp } from '@/lib/yield-sources';
import type { FigureSource } from './figure-source';
import { AsOf } from './source-line';

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The product page's headline APY: the number, what window it is, then one row of facts (shorter
 * windows, the T-bill and median peer gaps), a note only when the windows disagree, and the source.
 */
export function YieldHeadline({
  v,
  pos,
  tbillApy,
  source,
  now,
  reported = null,
}: {
  v: VaultSummary;
  pos: Position;
  tbillApy: number | null;
  source: FigureSource;
  /** Time of the read the page renders (universe), for the stale badge. */
  now: number;
  /** The provider's own net APY where it differs from the house headline, stated once. */
  reported?: { provider: string; apy: number } | null;
}) {
  const w = v.apyWindows;
  const shorter = w && w.d30 !== null ? w : null;
  const gap = apyWindowGap(v);
  const wide = gap !== null && Math.abs(gap) >= APY_WINDOW_GAP;
  // The observations the headline window actually spans, when we computed it ourselves: a "30d"
  // figure can run over 31 or 32 days when the feed did not update on the exact day.
  const house = v.houseApy ?? null;
  const span =
    pos.headline === null
      ? null
      : house && pos.headline === house.apy
        ? { actualDays: house.days, fromT: house.fromT, toT: house.toT }
        : pos.headline === w?.d30
          ? (w?.spans?.d30 ?? null)
          : null;
  const medianGap = pos.headline !== null && pos.median !== null ? pos.headline - pos.median : null;

  const facts: { label: string; value: string; tone?: 'up' | 'stale' }[] = [];
  if (shorter?.d7 !== null && shorter?.d7 !== undefined)
    facts.push({ label: '7 days', value: pct(shorter.d7), tone: wide ? 'stale' : undefined });
  if (shorter?.d1 !== null && shorter?.d1 !== undefined)
    facts.push({ label: '1 day', value: pct(shorter.d1) });
  if (pos.usd && tbillApy !== null && pos.tbillGap !== null)
    facts.push({
      label: `vs 3M T-bill, ${pct(tbillApy)}`,
      value: pp(pos.tbillGap),
      tone: pos.tbillGap > 0 ? 'up' : undefined,
    });
  if (medianGap !== null && pos.median !== null)
    facts.push({ label: `vs median peer, ${pct(pos.median)}`, value: pp(medianGap) });
  if (reported)
    facts.push({ label: `Net APY, as reported by ${reported.provider}`, value: pct(reported.apy) });

  // Counted incentives sit on top of the headline, so "with them" adds them to the same number.
  const on = onHeadline(v);
  const incentives =
    on && on.base !== null && on.total !== null && on.total - on.base > 0.00005
      ? { add: on.total - on.base, total: on.total }
      : null;

  return (
    <div>
      <div className="text-[14px] text-muted">Where this yield sits</div>
      <div className="mt-3 text-[44px] leading-none font-medium tracking-[-0.03em] tabular-nums sm:text-[52px] lg:text-[64px]">
        {pos.headline === null ? '—' : pct(pos.headline)}
      </div>
      <p className="mt-2 text-[15px] text-muted">
        {pos.headline === null ? pos.sentence : capitalise(pos.window)}
        {span ? (
          <span className="block text-[13px] text-faint">
            Measured over {num(span.actualDays, 1)} days, {date(span.fromT)} – {date(span.toT)},
            between the two readings used.
          </span>
        ) : null}
      </p>

      {pos.headline !== null && facts.length ? (
        <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 border-y border-rule py-4 md:flex md:gap-0 md:[&>div]:pr-6 md:[&>div+div]:border-l md:[&>div+div]:border-rule md:[&>div+div]:pl-6">
          {facts.map((f) => (
            <div key={f.label} className="min-w-0">
              <dt className="text-[13px] text-muted">{f.label}</dt>
              <dd
                className={`mt-1 font-mono text-[17px] tabular-nums ${
                  f.tone === 'up' ? 'text-accent' : f.tone === 'stale' ? 'text-stale' : 'text-ink'
                }`}
              >
                {f.value}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {wide && gap !== null ? (
        <p className="mt-3 text-[13px] text-stale">
          The 30-day figure is {Math.abs(gap * 100).toFixed(2)} pp {gap > 0 ? 'above' : 'below'} the
          7-day one: the 30 days include rates the last week did not see.
        </p>
      ) : null}
      {incentives ? (
        <p className="mt-2 text-[13px] text-muted">
          Plus {pct(incentives.add)} in counted incentives, {pct(incentives.total)} with them.
          Incentives are paid in reward tokens and can stop.
        </p>
      ) : null}
      <p className="mt-3 text-[12px] text-faint">
        Source: {source.label}, <AsOf source={source} now={now} />.{' '}
        <ApyInfo
          v={v}
          align="start"
          lines={
            reported && span
              ? [
                  `The realised change of the share price over ${num(span.actualDays, 1)} days, ${date(span.fromT)} – ${date(span.toT)}, compounded to a year. Fees taken in the share price are in it; rewards are not.`,
                  `We use the last on-chain share-price reading of each day. ${reported.provider}’s own figure, ${pct(reported.apy)}, is stated beside it as reported, not used here.`,
                ]
              : undefined
          }
        />
      </p>
    </div>
  );
}
