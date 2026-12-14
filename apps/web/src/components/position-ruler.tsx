import type { Position } from '@/lib/vault-position';

const f2 = (ratio: number) => (ratio * 100).toFixed(2);

/**
 * One scale from 0 to max percent. Every comparable product is a dot, the T-bill and the median
 * peer are labelled markers, and this vault is the large dot with its base-to-total range.
 */
export function PositionRuler({
  pos,
  base,
  total,
  incentives,
  tracked,
}: {
  pos: Position;
  base: number | null;
  total: number | null;
  /** Counted incentives, ratio. */
  incentives: number | null;
  tracked: boolean;
}) {
  const max = pos.maxPct;
  const at = (ratio: number) => Math.min(100, Math.max(0, (ratio * 100 * 100) / max));
  const step = max > 30 ? 5 : 2;
  const ticks = Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step);

  const dot = total ?? base;
  const left = base ?? dot;
  const close =
    pos.tbill !== null &&
    pos.median !== null &&
    Math.abs(pos.median - pos.tbill) * 100 < max * 0.14;
  const selfRight = dot !== null && at(dot) > 78;
  /** On a phone the scale is narrow, so labels past the middle open to the left. */
  const selfLate = dot !== null && at(dot) > 40;

  const summary = [
    pos.tbill !== null ? `3M T-bill ${f2(pos.tbill)}%` : null,
    pos.median !== null ? `median peer ${f2(pos.median)}%` : null,
    dot !== null ? `this vault ${f2(dot)}%` : null,
    `${pos.peers.length} other ${pos.unit} products`,
  ]
    .filter(Boolean)
    .join(', ');

  const selfLabel =
    base !== null && tracked && incentives !== null && incentives > 0
      ? `base ${f2(base)} + incentives ${f2(incentives)}`
      : base !== null && !tracked
        ? `base ${f2(base)}, total not measured`
        : base !== null && total !== null && Math.abs(total - base) > 0.00005
          ? `base ${f2(base)}, total ${f2(total)}`
          : null;

  return (
    <div
      role="img"
      aria-label={`Yield scale: ${summary}`}
      className="relative h-[132px] select-none"
    >
      {/* track */}
      <div className="absolute inset-x-0 top-[52px] h-3 rounded-full bg-canvas" />
      {pos.tbill !== null ? (
        <div
          className="absolute top-[52px] right-0 h-3 rounded-r-full bg-accent-soft"
          style={{ left: `${at(pos.tbill)}%` }}
        />
      ) : null}

      {pos.peers.map((p) => (
        <span
          key={p.slug}
          title={`${p.name} ${f2(p.value)}%${p.value * 100 > max ? ', beyond the scale' : ''}`}
          className="absolute top-[58px] size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-s3"
          style={{ left: `${at(p.value)}%` }}
        />
      ))}

      {pos.tbill !== null ? (
        <Marker
          x={at(pos.tbill)}
          tone="ink"
          flip={close}
          title="3M T-bill"
          sub={`${f2(pos.tbill)}%`}
        />
      ) : null}
      {pos.median !== null ? (
        <Marker
          x={at(pos.median)}
          tone="muted"
          title="Median peer"
          sub={`${f2(pos.median)}%, ${pos.peers.length} ${pos.unit} ${pos.peers.length === 1 ? 'vault' : 'vaults'}`}
        />
      ) : null}

      {dot !== null ? (
        <>
          {left !== null && left < dot ? (
            <span
              className="absolute top-[58px] h-1 -translate-y-1/2 rounded-full bg-accent"
              style={{ left: `${at(left)}%`, width: `${at(dot) - at(left)}%` }}
            />
          ) : null}
          <span
            className="absolute top-[58px] size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent ring-2 ring-surface"
            style={{ left: `${at(dot)}%` }}
          />
          <span
            className="absolute top-[64px] h-[22px] w-px bg-accent"
            style={{ left: `${at(dot)}%` }}
          />
          <div
            className={`absolute top-[84px] text-[12px] leading-4 whitespace-nowrap ${
              selfRight
                ? '-translate-x-full pr-2 text-right'
                : selfLate
                  ? 'pl-2 max-sm:-translate-x-full max-sm:pr-2 max-sm:text-right'
                  : 'pl-2'
            }`}
            style={{ left: `${at(dot)}%` }}
          >
            <div className="font-medium text-accent">This vault</div>
            {selfLabel ? <div className="font-mono text-muted">{selfLabel}</div> : null}
          </div>
        </>
      ) : null}

      {pos.beyond ? (
        <div className="absolute top-[66px] right-0 font-mono text-[11px] text-faint">
          {pos.beyond} beyond {max}% ›
        </div>
      ) : null}

      {/* axis */}
      <div className="absolute inset-x-0 bottom-0 h-4 font-mono text-[11px] text-faint">
        {ticks.map((t, i) => (
          <span
            key={t}
            className={`absolute ${i % 2 === 1 && i !== ticks.length - 1 ? 'max-sm:hidden' : ''} ${i === 0 ? '' : i === ticks.length - 1 ? '-translate-x-full' : '-translate-x-1/2'}`}
            style={{ left: `${(t * 100) / max}%` }}
          >
            {t}%
          </span>
        ))}
      </div>
    </div>
  );
}

function Marker({
  x,
  tone,
  title,
  sub,
  flip,
}: {
  x: number;
  tone: 'ink' | 'muted';
  title: string;
  sub: string;
  flip?: boolean;
}) {
  return (
    <>
      <span
        className={`absolute top-[14px] h-[42px] w-px ${tone === 'ink' ? 'bg-ink' : 'bg-muted'}`}
        style={{ left: `${x}%` }}
      />
      <div
        className={`absolute top-0 text-[12px] leading-4 whitespace-nowrap ${
          flip
            ? '-translate-x-full pr-2 text-right'
            : x > 60
              ? 'pl-2 max-sm:-translate-x-full max-sm:pr-2 max-sm:text-right'
              : 'pl-2'
        }`}
        style={{ left: `${x}%` }}
      >
        <div className={`font-medium ${tone === 'ink' ? 'text-ink' : 'text-muted'}`}>{title}</div>
        <div className="font-mono text-muted">{sub}</div>
      </div>
    </>
  );
}
