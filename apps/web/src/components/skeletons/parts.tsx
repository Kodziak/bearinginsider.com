import type { CSSProperties, ReactNode } from 'react';
import { Bone, TextBone } from '../skeleton';

/**
 * Building blocks for page-level skeletons. Heights are measured on the loaded page at the four
 * widths we check (390, 820, 1180, 1440) and applied at the matching Tailwind breakpoints
 * (base, md, lg, xl), so a skeleton takes the same box as the content it stands in for.
 */
export type H4 = readonly [phone: number, ipad: number, laptop: number, desktop: number];
/** The phone height as a CSS length, where it follows the content, such as a list of saved items. */
type Heights = H4 | readonly [phone: string, ipad: number, laptop: number, desktop: number];

/** Bone fill for bones that sit on the page background or on a tile, where the default fill vanishes. */
export const ON_GREY: CSSProperties = { background: 'var(--color-rule)' };

export const CARD = 'rounded-[20px] border border-rule bg-surface';
/** Same padding as `<Card className="p-4 sm:p-5 lg:p-7">`. */
export const PAD = 'p-4 sm:p-5 lg:p-7';

const vars = (p: string, h: Heights): CSSProperties =>
  ({
    [`--${p}0`]: typeof h[0] === 'string' ? h[0] : `${h[0]}px`,
    [`--${p}1`]: `${h[1]}px`,
    [`--${p}2`]: `${h[2]}px`,
    [`--${p}3`]: `${h[3]}px`,
  }) as CSSProperties;

// Literal class strings so Tailwind sees them.
const HEIGHT = 'h-(--h0) md:h-(--h1) lg:h-(--h2) xl:h-(--h3)';
const ROW = 'h-(--r0) md:h-(--r1) lg:h-(--r2) xl:h-(--r3)';

/** A block with a fixed height per breakpoint. */
export function Sized({
  h,
  className = '',
  children,
  inline = false,
}: {
  h: H4;
  className?: string;
  children?: ReactNode;
  /** Render a block-level span, for use inside a paragraph. */
  inline?: boolean;
}) {
  const Tag = inline ? 'span' : 'div';
  return (
    <Tag
      className={`${inline ? 'block' : ''}${HEIGHT} overflow-hidden ${className}`}
      style={vars('h', h)}
    >
      {children}
    </Tag>
  );
}

/** A card with a fixed height per breakpoint and an accessible busy label. */
export function SizedCard({
  label,
  h,
  className = '',
  children,
}: {
  label: string;
  h: Heights;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <section
      role="status"
      aria-busy="true"
      aria-label={label}
      className={`${CARD} ${HEIGHT} flex min-w-0 flex-col overflow-hidden ${className}`}
      style={vars('h', h)}
    >
      {children}
    </section>
  );
}

/** A card with padding, a real title, an optional subtitle line and a chart or list below. */
export function PanelBone({
  label,
  title,
  h,
  className = '',
  subtitle = true,
  rows = 0,
  chart = false,
}: {
  label: string;
  title?: ReactNode;
  h: H4;
  className?: string;
  /** A string renders for real (static copy); true draws a bone; false leaves it out. */
  subtitle?: boolean | string;
  rows?: number;
  chart?: boolean;
}) {
  return (
    <SizedCard label={label} h={h} className={`${PAD} ${className}`}>
      {title ? (
        <h2 className="text-[17px] font-medium tracking-[-0.01em] text-ink">{title}</h2>
      ) : (
        <TextBone w={160} size={17} />
      )}
      {typeof subtitle === 'string' ? (
        <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p>
      ) : subtitle ? (
        <TextBone w="55%" size={13} className="mt-0.5" />
      ) : null}
      {chart ? <Bone className="mt-5 min-h-0 flex-1" style={{ borderRadius: 16 }} /> : null}
      {rows ? (
        <div className="mt-3 flex flex-col">
          {Array.from({ length: rows }, (_, i) => (
            <span key={i} className="flex items-center justify-between gap-6 py-3">
              <Bone className="h-3" style={{ width: `${38 + ((i * 17) % 24)}%` }} />
              <Bone className="h-3 w-14 shrink-0" />
            </span>
          ))}
        </div>
      ) : null}
    </SizedCard>
  );
}

/**
 * A table header row plus `n` body rows. Row height is given per breakpoint; the parent clips the
 * rows that do not fit, so pass more than needed rather than less.
 */
export function RowBones({
  n,
  h,
  cols = 4,
  headH = 47,
  lead = true,
}: {
  n: number;
  h: H4;
  cols?: number;
  /** Header row height; 0 for none. */
  headH?: number;
  /** Avatar before the name. */
  lead?: boolean;
}) {
  return (
    <div aria-hidden style={vars('r', h)}>
      {headH ? <div className="border-y border-rule bg-wash" style={{ height: headH }} /> : null}
      {Array.from({ length: n }, (_, i) => (
        <div
          key={i}
          className={`${ROW} flex items-center gap-4 border-b border-rule px-4 sm:px-5 lg:px-7`}
        >
          {lead ? <Bone className="size-9 shrink-0" /> : null}
          <span className="flex min-w-0 flex-1 flex-col gap-2">
            <Bone className="h-3 w-[45%] max-w-[220px]" />
            <Bone className="h-2.5 w-[30%] max-w-[140px]" />
          </span>
          {Array.from({ length: cols }, (_, j) => (
            <Bone key={j} className={`h-3 w-16 ${j > 0 ? 'hidden sm:block' : ''}`} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Filter chrome: a row of pill controls and a count, in a box of the measured height. */
export function FilterBone({ h, pills = 6 }: { h: H4; pills?: number }) {
  return (
    <Sized
      h={h}
      className="flex flex-col gap-3 px-4 py-4 sm:px-5 lg:flex-row lg:items-start lg:justify-between lg:gap-4 lg:px-7"
    >
      <span aria-hidden className="flex flex-1 flex-wrap gap-2">
        {Array.from({ length: pills }, (_, i) => (
          <Bone key={i} className="h-11 w-[calc(50%-4px)] sm:w-36" />
        ))}
      </span>
      <TextBone w={64} size={13} className="shrink-0" />
    </Sized>
  );
}

/** A few lines of small body text, in a box of the measured height. */
export function TextBlock({
  h,
  lines = 3,
  size = 13,
  className = '',
}: {
  h: H4;
  lines?: number;
  size?: number;
  className?: string;
}) {
  return (
    <Sized h={h} className={className}>
      <div aria-hidden className="flex flex-col">
        {Array.from({ length: lines }, (_, i) => (
          <TextBone key={i} w={i === lines - 1 ? '55%' : '100%'} size={size} />
        ))}
      </div>
    </Sized>
  );
}

/** A card with filter chrome on top and a table below, capped to about a screen and a half. */
export function TableCardSkeleton({
  label,
  h,
  filter,
  rowH,
  pills,
  cols,
}: {
  label: string;
  h: H4;
  filter: H4;
  rowH: H4;
  pills?: number;
  cols?: number;
}) {
  return (
    <SizedCard label={label} h={h}>
      <FilterBone h={filter} pills={pills} />
      <RowBones n={14} h={rowH} cols={cols} />
    </SizedCard>
  );
}
