/**
 * Share of a market's supply that is borrowed, as a ring: the drawn arc is the borrowed part. At
 * 90% or more it turns amber, because withdrawals then depend on repayments or new supply.
 */
export const HIGH_UTILIZATION = 0.9;

export function UtilizationRing({
  value,
  size = 28,
  target,
}: {
  value: number;
  size?: number;
  /** Draws a short tick across the ring at this share (a rate model's target). */
  target?: number;
}) {
  const v = Math.min(1, Math.max(0, value));
  const r = 11;
  const c = 2 * Math.PI * r;
  const high = v >= HIGH_UTILIZATION;
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden className="shrink-0 -rotate-90">
      <circle cx="14" cy="14" r={r} fill="none" strokeWidth="3.5" className="stroke-s3" />
      <circle
        cx="14"
        cy="14"
        r={r}
        fill="none"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeDasharray={`${(v * c).toFixed(2)} ${c.toFixed(2)}`}
        className={`anim-ring ${high ? 'stroke-stale' : 'stroke-accent'}`}
        style={{ ['--len' as string]: (v * c).toFixed(2) }}
      />
      {target !== undefined ? (
        <line
          x1="14"
          x2="14"
          y1="0.5"
          y2="6"
          strokeWidth="1.5"
          className="stroke-ink"
          transform={`rotate(${target * 360 + 90} 14 14)`}
        />
      ) : null}
    </svg>
  );
}
