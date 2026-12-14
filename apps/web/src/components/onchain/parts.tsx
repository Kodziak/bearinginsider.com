import type { ReactNode } from 'react';
import { AddressRef } from '@/components/vault/address-ref';
import { EXPLORER, shortAddress } from '@/lib/format';

/** Link to an address or transaction on the chain's explorer. */
export function ExplorerLink({
  chainId,
  address,
  tx,
  label,
}: {
  chainId: number;
  address?: string;
  tx?: string;
  label?: string;
}) {
  // An address opens our own address page, with the explorer one icon away.
  if (address && !tx && !label)
    return <AddressRef chainId={chainId} address={address} className="font-mono text-[12px]" />;
  const base = EXPLORER[chainId];
  const text = label ?? shortAddress(address ?? tx ?? '');
  if (!base) return <span className="font-mono text-[12px]">{text}</span>;
  const href = tx ? base.replace('/address/', '/tx/') + tx : base + address;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="font-mono text-[12px] text-muted underline decoration-rule underline-offset-2 transition-colors duration-150 hover:text-ink"
    >
      {text}
    </a>
  );
}

/** Method, sample and source line under a block of facts. */
export function FactsFooter({ children }: { children: ReactNode }) {
  return (
    <div className="mt-4 flex flex-col gap-1 text-[13px] leading-relaxed text-faint">
      <p>{children}</p>
    </div>
  );
}

/** Card shell with the project's card look and responsive padding. */
export function FactsCard({
  title,
  subtitle,
  children,
  bare = false,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  /** Without the card frame and title, for use inside another card (a switch panel). */
  bare?: boolean;
}) {
  if (bare) {
    return (
      <div>
        {subtitle ? <p className="text-[13px] text-muted">{subtitle}</p> : null}
        <div className="mt-4">{children}</div>
      </div>
    );
  }
  return (
    <section className="rounded-[20px] border border-rule bg-surface p-4 sm:p-5 lg:p-7">
      <h2 className="text-[17px] font-medium tracking-tight text-ink">{title}</h2>
      {subtitle ? <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function NotComputed({ title, bare = false }: { title: string; bare?: boolean }) {
  return (
    <FactsCard title={title} bare={bare}>
      <p className="text-[14px] text-muted">
        Not computed yet. The indexer has not produced this snapshot.
      </p>
    </FactsCard>
  );
}

/** Fits its card: no sideways scroll, cells wrap. A wider table drops columns with container queries. */
export function ScrollTable({ children }: { children: ReactNode }) {
  return (
    <div className="@container">
      <table className="w-full border-collapse text-[14px] tabular-nums">{children}</table>
    </div>
  );
}

export const th =
  'whitespace-nowrap border-b border-rule px-2 py-2 text-right text-[13px] font-medium text-muted first:pl-0 first:text-left @min-[640px]:px-3';
export const td =
  'whitespace-nowrap first:whitespace-normal border-b border-rule px-2 py-2.5 text-right align-top text-ink first:pl-0 first:text-left first:text-muted @min-[640px]:px-3';

/**
 * Column visibility by the card's own width. A column carries `COL[n]`; the same fact folded into
 * the first cell carries `FOLD[n]`, so nothing disappears when the column drops.
 */
export const COL = {
  420: 'hidden @min-[420px]:table-cell',
  520: 'hidden @min-[520px]:table-cell',
  640: 'hidden @min-[640px]:table-cell',
  760: 'hidden @min-[760px]:table-cell',
  880: 'hidden @min-[880px]:table-cell',
  1000: 'hidden @min-[1000px]:table-cell',
} as const;
export const FOLD = {
  420: '@min-[420px]:hidden',
  520: '@min-[520px]:hidden',
  640: '@min-[640px]:hidden',
  760: '@min-[760px]:hidden',
  880: '@min-[880px]:hidden',
  1000: '@min-[1000px]:hidden',
} as const;

/** A muted "label value" line under the first cell, shown only while its column is dropped. */
export function Fold({
  at,
  label,
  children,
}: {
  at: keyof typeof FOLD;
  label: string;
  children: ReactNode;
}) {
  return (
    <span className={`block text-[13px] font-normal text-muted ${FOLD[at]}`}>
      {label} {children}
    </span>
  );
}

export function hours(h: number | null): string {
  if (h === null) return '—';
  if (h < 48) return `${h.toFixed(1)} h`;
  return `${h.toFixed(0)} h (${(h / 24).toFixed(1)} days)`;
}

export const int = (n: number) => n.toLocaleString('en-US');
export function units(n: number): string {
  if (n >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: 0 });
  return n.toLocaleString('en-US', { maximumSignificantDigits: 4 });
}
