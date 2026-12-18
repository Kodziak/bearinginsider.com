import { Info } from 'lucide-react';
import { HoverTip } from '@/components/hover-tip';
import { apyMethod } from '@/lib/apy-method';
import type { VaultSummary } from '@/lib/data';
import { pct } from '@/lib/format';

/** Gap between the 30-day and 7-day APY (ratio) from which the windows are shown in the stale tone. */
export const APY_WINDOW_GAP = 0.03;

type V = Pick<VaultSummary, 'apyWindows' | 'apySource' | 'upshift' | 'earn' | 'provider'>;

/** 30-day minus 7-day APY, ratio. Null when either window is missing. */
export function apyWindowGap(v: V): number | null {
  const w = v.apyWindows;
  if (!w || w.d30 === null || w.d7 === null) return null;
  return w.d30 - w.d7;
}

/** The window of a product whose source gives a single rate, in a few words. */
function singleRate(v: V): string | null {
  switch (v.apySource) {
    case 'euler-api':
    case 'euler-onchain':
      return 'Rate now';
    case 'accountable-api':
      return 'As reported';
    case 'upshift-api':
      return v.upshift?.netApyWindowDays
        ? `${v.upshift.netApyWindowDays}d realised`
        : 'As reported';
    case 'share-price-7d':
      return `${v.earn?.apyWindowDays ? Math.round(v.earn.apyWindowDays) : 7}d realised`;
    default:
      return null;
  }
}

const gapText = (gap: number) =>
  `The 30-day figure is ${Math.abs(gap * 100).toFixed(2)} pp ${gap > 0 ? 'above' : 'below'} the 7-day one`;

/**
 * Shorter windows next to a 30-day headline APY: "7d 10.81% · 1d 8.46%". In the stale tone when
 * the 30-day and 7-day figures are 3 pp or more apart. For a product with a single rate, the
 * window that rate covers ("Rate now" for Euler).
 */
export function ApyWindows({
  v,
  className = '',
  info = false,
}: {
  v: V;
  className?: string;
  /** Add the (i) with how the APY is computed. Not inside a link. */
  info?: boolean;
}) {
  const w = v.apyWindows;
  // A headline that is not a 30-day figure (Avant's 7d) names its window instead.
  if (!w || w.d30 === null) {
    const only = singleRate(v);
    return only ? (
      <span
        // Block-level, like the 7d/1d line: an inline label sits beside the figure in a nowrap
        // cell and doubles the column's minimum width. Wraps only on the narrowest tables.
        className={`flex items-center justify-end gap-1 text-[12px] whitespace-nowrap text-muted @max-[340px]:whitespace-normal ${className}`}
      >
        {only}
        {info ? <ApyInfo v={v} /> : null}
      </span>
    ) : null;
  }
  const gap = apyWindowGap(v);
  const wide = gap !== null && Math.abs(gap) >= APY_WINDOW_GAP;
  const parts = [
    w.d7 === null ? null : { k: '7d', value: w.d7, flag: wide },
    w.d1 === null ? null : { k: '1d', value: w.d1, flag: false },
  ].filter((x) => x !== null);
  if (parts.length === 0) return null;
  const title = `Realized APY: 30d ${pct(w.d30)}, 7d ${pct(w.d7)}, 1d ${pct(w.d1)}.${
    wide ? ` ${gapText(gap)}.` : ''
  }`;
  return (
    <span
      title={title}
      className={`flex flex-nowrap items-center justify-end gap-x-1 text-[12px] whitespace-nowrap ${className}`}
    >
      {parts.map((p, i) => (
        // On a narrow table the 1d figure goes, so the line never wraps (the title still has it).
        <span key={p.k} className={`whitespace-nowrap ${i > 0 ? '@max-[480px]:hidden' : ''}`}>
          {i > 0 ? <span className="mr-1 text-faint">·</span> : null}
          <span className="text-faint">{p.k}</span>{' '}
          <span className={`font-mono tabular-nums ${p.flag ? 'text-stale' : 'text-muted'}`}>
            {pct(p.value)}
          </span>
        </span>
      ))}
      {info ? <ApyInfo v={v} className="ml-0.5" /> : null}
    </span>
  );
}

/** The (i) next to an APY: how it is measured, from which readings, and why it can differ from a protocol app. */
export function ApyInfo({
  v,
  lines,
  align = 'end',
  className = '',
}: {
  v?: V;
  /** Explanation lines; defaults to the product's own (apyMethod). */
  lines?: string[];
  align?: 'start' | 'end';
  className?: string;
}) {
  return (
    <HoverTip
      isolate
      wide
      align={align}
      className={`align-middle ${className}`}
      ariaLabel="How this APY is computed"
      buttonClassName="relative inline-flex size-4 items-center justify-center text-faint transition-colors duration-150 before:absolute before:-inset-3 hover:text-ink"
      trigger={<Info size={13} aria-hidden />}
      content={
        <>
          <span className="block font-medium">How we compute it</span>
          {(lines ?? (v ? apyMethod(v) : [])).map((l) => (
            <span key={l} className="mt-1.5 block text-muted">
              {l}
            </span>
          ))}
        </>
      }
    />
  );
}

/** The general version, for a list whose rows mix sources (the per-product one is on each page). */
export const APY_METHOD_GENERAL = [
  'Net APY is what holders earned over the window, after fees, compounded to a year: (end ÷ start) ^ (365 ÷ days) − 1, from the share price or NAV each product reports. Rewards are shown apart.',
  'The headline window is 30 days. The 7d and 1d figures under it use the same readings over shorter windows, and show in amber when 30d and 7d differ by 3 pp or more: the 30 days then include days the last week did not, such as a short period of very high rates.',
  'Euler vaults show the rate paid now; Upshift, and an Accountable vault with under seven days of our readings, show the figure their API reports.',
  'Protocol apps usually show the rate paid right now, so the two can differ.',
];
