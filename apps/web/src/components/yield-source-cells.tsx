import { pct } from '@/lib/format';
import { pp, type Classified } from '@/lib/yield-sources';
import { Pill } from './ui';

/** Right edge of the shared yield scale. Anything above is clipped and marked. */
export const SCALE_MAX = 0.16;
const HATCH =
  'repeating-linear-gradient(135deg, var(--color-gold) 0 2px, var(--color-gold-soft) 2px 4px)';

export function Incentives({ r }: { r: Classified }) {
  const y = r.vault.yield;
  if (!y || r.section === 'waiting') return <span className="text-faint">—</span>;
  if (!y.incentivesTracked) return <span className="text-[13px] text-muted">Not tracked</span>;
  if (y.incentives.length === 0) return <span className="text-[13px] text-muted">None</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {y.incentives.map((i, n) => (
        <span
          key={`${i.form}-${i.name}-${n}`}
          title={i.note ?? undefined}
          className={`inline-flex min-h-6 max-w-full flex-wrap items-center gap-x-1 rounded-full border px-2.5 py-0.5 text-[12px] wrap-anywhere ${
            i.inTotal
              ? 'border-gold-soft bg-gold-soft text-ink'
              : 'border-rule bg-surface text-muted'
          }`}
        >
          <span className="truncate">{i.name}</span>
          <span className="text-faint">{i.via ?? (i.unit === 'apr' ? 'APR' : i.form)}</span>
          <span className="font-mono tabular-nums">{i.apy === null ? '—' : pct(i.apy)}</span>
          {i.inTotal ? null : <span className="text-faint">not in total</span>}
        </span>
      ))}
    </span>
  );
}

/** Above the T-bill is pine; at or below it is plain muted. */
const tone = (x: number | null) => (x !== null && x > 0 ? 'text-accent' : 'text-muted');

export function VsTbill({ r, start = false }: { r: Classified; start?: boolean }) {
  if (r.section === 'waiting') return <span className="text-faint">—</span>;
  if (!r.cmp) {
    // Folded under the product name it wraps with the name; in its own column it stays on one line.
    return (
      <span className={`text-[13px] text-muted ${start ? '' : 'whitespace-nowrap'}`}>
        {r.note ?? '—'}
      </span>
    );
  }
  const { baseSpread, totalSpread, reliesOnPoints } = r.cmp;
  return (
    <span
      className={`flex flex-col gap-0.5 font-mono text-[13px] whitespace-nowrap tabular-nums ${start ? 'items-start' : 'items-end'}`}
    >
      {baseSpread !== null ? (
        <span className={tone(baseSpread)}>
          <span className="font-sans text-faint">base </span>
          {pp(baseSpread)}
        </span>
      ) : null}
      {totalSpread !== null ? (
        <span className={tone(totalSpread)}>
          <span className="font-sans text-faint">total </span>
          {pp(totalSpread)}
        </span>
      ) : (
        <span className="font-sans text-[12px] text-faint">total not measured</span>
      )}
      {reliesOnPoints ? <Pill tone="stale">Points estimate</Pill> : null}
    </span>
  );
}

/**
 * One bar on the table-wide scale, with the T-bill line at the same x in every row. The plot is
 * absolutely positioned inside a relative cell, so the line spans the full row height.
 */
export function Plot({ r, tbillApy }: { r: Classified; tbillApy: number | null }) {
  const y = r.vault.yield;
  if (!y || r.section === 'waiting') return null;
  const x = (v: number) => Math.max(0, Math.min(1, v / SCALE_MAX)) * 100;
  const counted = y.incentives.filter((i) => i.inTotal && i.apy !== null && i.apy > 0);
  const segs: { key: string; from: number; to: number; kind: 'base' | 'inc' | 'unsplit' }[] = [];
  if (!y.incentivesTracked) {
    if (y.base !== null) segs.push({ key: 'b', from: 0, to: y.base, kind: 'base' });
  } else if (y.base === null) {
    if (y.total !== null) segs.push({ key: 'u', from: 0, to: y.total, kind: 'unsplit' });
  } else {
    let at = y.base;
    segs.push({ key: 'b', from: 0, to: y.base, kind: 'base' });
    for (const i of counted) {
      segs.push({ key: i.name, from: at, to: at + (i.apy ?? 0), kind: 'inc' });
      at += i.apy ?? 0;
    }
  }
  const end = Math.max(0, ...segs.map((s) => s.to));
  const clipped = end > SCALE_MAX;
  const label = y.incentivesTracked
    ? `Base ${pct(y.base)}, total ${pct(y.total)}`
    : `Base ${pct(y.base)}, total not measured`;
  return (
    <span aria-hidden={segs.length === 0} className="absolute inset-y-0 right-4 left-4 block">
      <span className="absolute inset-y-0 right-3.5 left-0">
        <span
          role="img"
          aria-label={`${label}${clipped ? `, off the ${Math.round(SCALE_MAX * 100)}% scale` : ''}`}
          className={`absolute inset-x-0 top-1/2 flex h-2 -translate-y-1/2 overflow-hidden rounded-full bg-tile ${
            y.incentivesTracked ? '' : 'outline-1 outline-faint outline-dashed'
          }`}
        >
          {segs.flatMap((s) => {
            // Base yield is ink up to the T-bill and pine only for the part above it.
            const cut = s.kind === 'base' && tbillApy !== null ? Math.min(s.to, tbillApy) : s.to;
            const parts: { k: string; from: number; to: number; cls: string }[] =
              s.kind === 'base'
                ? [
                    { k: `${s.key}-lo`, from: s.from, to: cut, cls: 'bg-ink' },
                    ...(cut < s.to
                      ? [{ k: `${s.key}-hi`, from: cut, to: s.to, cls: 'bg-accent' }]
                      : []),
                  ]
                : [{ k: s.key, from: s.from, to: s.to, cls: s.kind === 'unsplit' ? 'bg-s3' : '' }];
            return parts.map((p) => (
              <span
                key={p.k}
                className={`absolute inset-y-0 ${p.cls}`}
                style={{
                  left: `${x(p.from)}%`,
                  width: `${x(p.to) - x(p.from)}%`,
                  ...(s.kind === 'inc' ? { backgroundImage: HATCH } : null),
                }}
              />
            ));
          })}
        </span>
        {tbillApy !== null ? (
          <span
            aria-hidden
            className="absolute inset-y-0 w-px bg-ink/60"
            style={{ left: `${x(tbillApy)}%` }}
          />
        ) : null}
      </span>
      {clipped ? (
        <span
          title={`${pct(end)} is off the scale`}
          className="absolute top-1/2 right-0 -translate-y-1/2 text-[14px] leading-none font-medium text-muted"
        >
          ›
        </span>
      ) : null}
    </span>
  );
}
