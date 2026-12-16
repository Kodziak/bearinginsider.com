import Link from 'next/link';
import { MARK_HEADS, MARK_TAIL_OPACITY, MARK_TAILS, MARK_VIEWBOX } from '@/lib/brand-mark';

type Tone = 'dark' | 'light';

/** The swirl of seven compass needles. Graphite or paper only, never pine. */
export function Mark({ size = 26, tone = 'dark' }: { size?: number; tone?: Tone }) {
  const fill = tone === 'dark' ? '#f6f5f2' : '#141517';
  return (
    <svg width={size} height={size} viewBox={MARK_VIEWBOX} aria-hidden="true" className="shrink-0">
      <path d={MARK_HEADS} fill={fill} />
      <path d={MARK_TAILS} fill={fill} opacity={MARK_TAIL_OPACITY} />
    </svg>
  );
}

/**
 * The mark plus the two-tone wordmark, "Bearing" in ink and "Insider" in grey, no space between.
 * The full lockup fits the topbar at 390px, so it is not hidden on phones.
 */
export function Logo({ tone = 'dark', href = '/' }: { tone?: Tone; href?: string }) {
  return (
    <Link
      href={href}
      aria-label="BearingInsider, home"
      className={`flex shrink-0 items-center gap-2 ${tone === 'dark' ? 'text-[#f6f5f2]' : 'text-[#141517]'}`}
    >
      <Mark tone={tone} />
      <span className="text-[21px] leading-none font-semibold tracking-[-0.04em]">
        Bearing
        <span className={tone === 'dark' ? 'text-[#a3a7ad]' : 'text-[#6b6f76]'}>Insider</span>
      </span>
    </Link>
  );
}
