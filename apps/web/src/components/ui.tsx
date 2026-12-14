import Image from 'next/image';
import { initials } from '@/lib/format';
import { chainLogo, curatorLogo, isLightLogo, providerLogo } from '@/lib/logos';
import type { ReactNode } from 'react';

export function Card({ children, className = '' }: { children?: ReactNode; className?: string }) {
  return (
    <section className={`rounded-[20px] border border-rule bg-surface ${className}`}>
      {children}
    </section>
  );
}

export function CardHeader({
  title,
  subtitle,
  aside,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <h2 className="text-[17px] font-medium tracking-[-0.01em] text-ink">{title}</h2>
        {subtitle ? <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p> : null}
      </div>
      {aside}
    </div>
  );
}

/**
 * The one tag shape on the site: 24px tall, fully round, 12px text, sentence case. Pill (filled,
 * by tone) and Chip (outlined, or accent) both draw it.
 */
export const TAG =
  'inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[12px] leading-none whitespace-nowrap';

export function Chip({
  children,
  tone = 'plain',
}: {
  children: ReactNode;
  tone?: 'plain' | 'accent';
}) {
  return (
    <span
      className={`${TAG} border ${
        tone === 'accent'
          ? 'border-accent-soft bg-accent-soft text-accent-deep'
          : 'border-rule bg-surface text-muted'
      }`}
    >
      {children}
    </span>
  );
}

/** Chain label with its mark. `chainId` is the chain id (or `ton` / `tron`); without it, text only. */
export function ChainTag({
  label,
  chainId,
  onTile = false,
}: {
  label: string;
  chainId?: number | string | null;
  /** On a grey tile the pill takes the card's white, or it would vanish. */
  onTile?: boolean;
}) {
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center gap-1 rounded-full ${onTile ? 'bg-surface' : 'bg-tile'} font-mono text-[11px] text-muted ${
        chainId === undefined || chainId === null ? 'px-2' : 'pr-2 pl-0.5'
      }`}
    >
      {chainId === undefined || chainId === null ? null : (
        <ChainMark chainId={chainId} name={label} size={16} />
      )}
      {label}
    </span>
  );
}

/** Chain mark (self-hosted logo, never invented) with initials as the fallback. */
export function ChainMark({
  chainId,
  name,
  size = 16,
}: {
  chainId: number | string;
  name: string;
  size?: 16 | 20 | 28;
}) {
  return <Avatar text={initials(name)} src={chainLogo(chainId)} tone="soft" size={size} />;
}

/** A mark and its text on one line, aligned to the text. */
export function Marked({ mark, children }: { mark: ReactNode; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 align-middle">
      {mark}
      <span>{children}</span>
    </span>
  );
}

/** Provider mark (our own logo) with the provider's initials as the fallback. */
export function ProviderMark({
  id,
  name,
  size = 20,
}: {
  id: string;
  name: string;
  size?: 16 | 20 | 28 | 36;
}) {
  return <Avatar text={initials(name)} src={providerLogo(id)} tone="soft" size={size} />;
}

/** Curator mark (square logo when the curator publishes one) with initials as the fallback. */
export function CuratorMark({ name, size = 20 }: { name: string; size?: 16 | 20 | 28 | 36 }) {
  return <Avatar text={initials(name)} src={curatorLogo(name)} tone="soft" size={size} />;
}

export type PillTone = 'up' | 'down' | 'stale' | 'muted' | 'accent' | 'ink';

const PILL_TONE: Record<PillTone, string> = {
  up: 'bg-up-soft text-up',
  down: 'bg-[#f7e8e7] text-down',
  stale: 'bg-stale-soft text-stale',
  muted: 'bg-tile text-muted',
  accent: 'bg-accent-soft text-accent-deep',
  ink: 'bg-tile text-ink',
};

/** A filled tag. `dot` draws a small leading dot in the given colour (a category, a series). */
export function Pill({
  children,
  tone,
  dot,
  title,
}: {
  children: ReactNode;
  tone: PillTone;
  dot?: string;
  title?: string;
}) {
  return (
    <span className={`${TAG} ${PILL_TONE[tone]}`} title={title}>
      {dot ? (
        <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ background: dot }} />
      ) : null}
      {children}
    </span>
  );
}

/**
 * Product, curator or provider mark. A real logo when we have one, otherwise initials.
 * The 1px inset outline keeps white logos from bleeding into a white card.
 */
export function Avatar({
  text,
  src,
  tone = 'accent',
  size = 36,
}: {
  text: string;
  src?: string | null;
  tone?: 'accent' | 'soft';
  size?: 16 | 20 | 28 | 36 | 48 | 64;
}) {
  const box = {
    16: 'size-4 rounded-full text-[8px]',
    20: 'size-5 rounded-full text-[9px]',
    28: 'size-7 rounded-full text-[11px]',
    36: 'size-9 rounded-full text-[13px]',
    48: 'size-12 rounded-full text-[15px]',
    64: 'size-16 rounded-full text-[18px]',
  }[size];
  // Fixed padding per size: a percentage padding resolves against the parent's width (a wide
  // table cell), which blew light logos up to many times their box.
  const pad = { 16: 'p-px', 20: 'p-0.5', 28: 'p-1', 36: 'p-1', 48: 'p-1.5', 64: 'p-2' }[size];
  if (src) {
    return (
      <Image
        src={src}
        alt=""
        width={size}
        height={size}
        unoptimized
        className={`${box} shrink-0 object-contain outline-1 -outline-offset-1 ${
          isLightLogo(src) ? `bg-ink ${pad} outline-transparent` : 'bg-surface outline-[#14151714]'
        }`}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={`${box} inline-flex shrink-0 items-center justify-center font-mono font-medium ${
        tone === 'accent' ? 'bg-ink text-white' : 'bg-tile text-muted'
      }`}
    >
      {text}
    </span>
  );
}

export function Progress({ value, tone = 'accent' }: { value: number; tone?: 'accent' | 'stale' }) {
  return (
    <span className="relative inline-block h-1 w-20 overflow-hidden rounded-full bg-tile">
      <span
        className={`anim-grow-x absolute inset-y-0 left-0 rounded-full ${tone === 'stale' ? 'bg-stale' : 'bg-ink'}`}
        style={{ width: `${Math.max(2, Math.min(100, value * 100))}%` }}
      />
    </span>
  );
}

export function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="px-6 py-4 first:pl-0">
      <div className="text-[13px] text-muted">{label}</div>
      <div className="mt-1 font-mono text-[15px] text-ink">{value}</div>
      {hint ? <div className="mt-0.5 text-[12px] text-faint">{hint}</div> : null}
    </div>
  );
}

/** A curator's wide wordmark on a fixed-size tile, so rows stay aligned whatever the mark's shape. */
export function Wordmark({ src, name }: { src: string; name: string }) {
  return (
    <span
      className={`inline-flex h-6 w-[88px] shrink-0 items-center justify-center rounded-full px-2.5 ${
        isLightLogo(src) ? 'bg-ink' : 'bg-surface outline-1 -outline-offset-1 outline-[#14151714]'
      }`}
    >
      <Image
        src={src}
        alt={name}
        width={72}
        height={16}
        unoptimized
        className="h-4 w-full object-contain"
      />
    </span>
  );
}
