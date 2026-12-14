import Link from 'next/link';

type Tone = 'dark' | 'light';

// The BI monogram: its full stop is the compass needle. Paths are the outlined brand asset
// (viewBox 122.9417 x 110). Graphite only; the needle's lower half is a 35% tint.
const BI_STEM =
  'M5.156 95v-80.029h32.039q8.808 0 14.717 2.632 5.908 2.631 8.862 7.251 2.981 4.619 2.981 10.607 0 4.7-1.907 8.245-1.88 3.545-5.156 5.801-3.25 2.229-7.439 3.169v.805q4.592 .188 8.594 2.579 4.028 2.363 6.526 6.633 2.497 4.27 2.497 10.205 0 6.338-3.142 11.333-3.115 4.995-9.238 7.895-6.123 2.874-15.147 2.874zM22.048 81.196h13.804q7.063 0 10.313-2.739 3.276-2.739 3.276-7.251 0-3.33-1.611-5.881-1.585-2.552-4.566-4.002-2.954-1.45-7.009-1.45h-14.207zM22.048 48.459h12.569q3.437 0 6.15-1.208 2.739-1.235 4.296-3.518 1.585-2.283 1.585-5.425 0-4.297-3.062-6.955-3.061-2.686-8.647-2.686h-12.891zM86.721 14.971v80.029h-16.892v-80.029z';
const NEEDLE_A = 'M29.315 .055l-4.18 28.151-20.828-14.612z';
const NEEDLE_B = 'M4.307 13.594l20.828 14.612-25.008 13.539z';

/** The BI monogram, in the colour of the surrounding text. */
export function Needle({ size = 22, tone = 'dark' }: { size?: number; tone?: Tone }) {
  const fill = tone === 'dark' ? '#f6f5f2' : '#141517';
  return (
    <svg
      width={(size * 122.9417) / 110}
      height={size}
      viewBox="0 0 122.9417 110"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d={BI_STEM} fill={fill} />
      <path transform="translate(93.5 53.35)" d={NEEDLE_A} fill={fill} />
      <path transform="translate(93.5 53.35)" d={NEEDLE_B} fill={fill} opacity=".35" />
    </svg>
  );
}

/**
 * Monogram plus the two-tone wordmark, "Bearing" in ink and "Insider" in grey, no space between.
 * The full lockup fits the topbar at 390px, so it is not hidden on phones.
 */
export function Logo({ tone = 'dark', href = '/' }: { tone?: Tone; href?: string }) {
  return (
    <Link
      href={href}
      aria-label="BearingInsider, home"
      className={`flex shrink-0 items-center gap-2.5 ${tone === 'dark' ? 'text-[#f6f5f2]' : 'text-[#141517]'}`}
    >
      <Needle size={22} tone={tone} />
      <span className="text-[21px] leading-none font-semibold tracking-[-0.04em]">
        Bearing
        <span className={tone === 'dark' ? 'text-[#a3a7ad]' : 'text-[#6b6f76]'}>Insider</span>
      </span>
    </Link>
  );
}
