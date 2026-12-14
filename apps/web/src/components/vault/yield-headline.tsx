import { APY_WINDOW_GAP, ApyInfo, apyWindowGap } from '@/components/apy-windows';
import type { VaultSummary, VaultYield } from '@/lib/data';
import { date, pct } from '@/lib/format';
import type { Position } from '@/lib/vault-position';
import { pp } from '@/lib/yield-sources';

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The product page's headline APY: the number, what window it is, then one row of facts (shorter
 * windows, the T-bill and median peer gaps), a note only when the windows disagree, and the source.
 */
export function YieldHeadline({
  v,
  pos,
  tbillApy,
  y,
  source,
}: {
  v: VaultSummary;
  pos: Position;
  tbillApy: number | null;
  y: VaultYield | null;
  source: { label: string; asOf: string | number | null };
}) {
  const w = v.apyWindows;
  const shorter = w && w.d30 !== null ? w : null;
  const gap = apyWindowGap(v);
  const wide = gap !== null && Math.abs(gap) >= APY_WINDOW_GAP;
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

  const incentives =
    y &&
    y.incentivesTracked &&
    y.base !== null &&
    y.total !== null &&
    Math.abs(y.total - y.base) > 0.00005
      ? { add: y.total - y.base, total: y.total }
      : null;

  return (
    <div>
      <div className="text-[14px] text-muted">Where this yield sits</div>
      <div className="mt-3 text-[44px] leading-none font-medium tracking-[-0.03em] tabular-nums sm:text-[52px] lg:text-[64px]">
        {pos.headline === null ? '—' : pct(pos.headline)}
      </div>
      <p className="mt-2 text-[15px] text-muted">
        {pos.headline === null ? pos.sentence : capitalise(pos.window)}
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
        Source: {source.label}, as of {source.asOf === null ? 'unknown' : date(source.asOf)}.{' '}
        <ApyInfo v={v} align="start" />
      </p>
    </div>
  );
}
