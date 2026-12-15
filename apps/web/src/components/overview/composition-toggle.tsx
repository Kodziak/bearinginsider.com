'use client';

import { LazyMotion, domMax, m, useReducedMotion } from 'motion/react';
import Link from 'next/link';
import { useId, useState } from 'react';
import { pct, usd } from '@/lib/format';
import type { Part } from '@/lib/overview';

interface View {
  key: string;
  label: string;
  /** Groups behind the rows (before the smallest are rolled into one). */
  groups: number;
  /** What the rows add up to: vault TVL, every tracked product, and the listed ones. */
  total: { tvl: number; products: number; listed: number };
  parts: (Part & { href?: string })[];
}

const count = (n: number) => `${n} ${n === 1 ? 'product' : 'products'}`;

/** "Measured TVL by provider, chain or category": one stacked bar and rows, switchable between provider, chain and category. */
export function CompositionToggle({ views }: { views: View[] }) {
  const [active, setActive] = useState(views[0]!.key);
  const uid = useId();
  const reduced = useReducedMotion();
  const view = views.find((v) => v.key === active) ?? views[0]!;
  return (
    <LazyMotion features={domMax}>
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[17px] font-medium tracking-[-0.01em] text-ink">
            Measured TVL by provider, chain or category
          </h2>
          <div
            role="group"
            aria-label="Group TVL by"
            className="inline-flex rounded-full bg-tile p-1"
          >
            {views.map((v) => (
              <button
                key={v.key}
                type="button"
                aria-pressed={v.key === active}
                onClick={() => setActive(v.key)}
                className={`relative h-9 rounded-full px-3 text-[13px] transition-[color,translate,scale] duration-150 active:scale-[0.96] lg:h-8 ${
                  v.key === active ? 'text-ink' : 'text-muted hover:text-ink'
                }`}
              >
                {v.key === active ? (
                  <m.span
                    layoutId={`seg-${uid}`}
                    aria-hidden
                    className="absolute inset-0 rounded-full border border-rule bg-surface"
                    transition={
                      reduced ? { duration: 0 } : { duration: 0.2, ease: [0.65, 0, 0.35, 1] }
                    }
                  />
                ) : null}
                <span className="relative">{v.label}</span>
              </button>
            ))}
          </div>
        </div>
        <div
          role="img"
          aria-label={`TVL by ${view.label.toLowerCase()}: ${view.parts.map((p) => `${p.label} ${pct(p.share, 0)}`).join(', ')}`}
          className="anim-sweep mt-5 flex h-3 gap-0.5 overflow-hidden rounded-full"
          style={{ ['--dur' as string]: '700ms' }}
        >
          {view.parts.map((p) => (
            <span key={p.key} style={{ width: `${p.share * 100}%`, background: p.color }} />
          ))}
        </div>
        <ul className="mt-3">
          {view.parts.map((p) => (
            <li
              key={p.key}
              className="flex min-h-11 items-center gap-2.5 border-b border-rule py-1.5 text-[14px] last:border-0"
            >
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: p.color }} />
              <span className="min-w-0 flex-1">
                {p.href ? (
                  <Link
                    href={p.href}
                    className="block truncate text-ink decoration-s3 underline-offset-2 hover:underline"
                  >
                    {p.label}
                  </Link>
                ) : (
                  <span className="block truncate text-ink" title={p.holds?.join(', ')}>
                    {p.label}
                  </span>
                )}
                <span className="block text-[12px] text-muted">
                  {count(p.products)}
                  {p.unmeasured ? `, ${p.unmeasured} not measured` : ''}
                  {p.holds ? `: ${p.holds.join(', ')}` : ''}
                </span>
              </span>
              <span className="font-mono text-ink tabular-nums">{usd(p.tvl)}</span>
              <span className="w-11 text-right font-mono text-muted tabular-nums">
                {pct(p.share, 0)}
              </span>
            </li>
          ))}
          <li className="flex min-h-11 items-center gap-2.5 border-t border-rule py-1.5 text-[14px]">
            <span className="size-2.5 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block text-ink">Total</span>
              <span className="block text-[12px] text-muted">
                {count(view.total.products)}, {view.total.listed} listed
              </span>
            </span>
            <span className="font-mono text-ink tabular-nums">{usd(view.total.tvl)}</span>
            <span className="w-11 text-right font-mono text-muted tabular-nums">100%</span>
          </li>
        </ul>
      </div>
    </LazyMotion>
  );
}
