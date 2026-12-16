'use client';

import { ArrowRight, TriangleAlert } from 'lucide-react';
import { Avatar, ChainMark } from '@/components/ui';
import { chainLabel, initials, pct, usd } from '@/lib/format';
import type { Box } from '@/lib/strategy/model';
import { chainOf, kindOf, logoOf, titleOf, units } from './text';
import { nextStep, type Plan } from './use-plan';

/** Amount, rate and the one thing the reader must know: the inside of a box, board and list alike. */
export function BoxBody({ p, box }: { p: Plan; box: Box }) {
  const st = p.r.boxes.get(box.id);
  const kind = kindOf(box, p.s, p.cat);
  const title = titleOf(box, st, p.cat);
  const chain = chainOf(box, st, p.cat);
  const issue = st?.issues[0];
  const tokenPrice = st?.token ? p.r.prices.open(st.token) : null;
  const next = nextStep(p, box.id);
  const own = ('apy' in box && box.apy !== null) || ('borrowApy' in box && box.borrowApy !== null);
  const rate = !st?.counted
    ? null
    : box.kind === 'borrow'
      ? `${pct(st.borrowApy)} interest · ${pct(st.ltv, 0)} of ${pct(st.pair?.maxLtv, 0)} LTV`
      : box.kind === 'loop'
        ? `${pct(st.leverage * (st.apy ?? 0) - (st.leverage - 1) * (st.borrowApy ?? 0))} net at ${st.leverage.toFixed(2)}×`
        : box.kind === 'deposit'
          ? `${pct(st.apy ?? 0)} APY${own ? '' : st.place?.apyLabel ? ` · ${st.place.apyLabel}` : ''}`
          : st.apy !== null
            ? `${pct(st.apy)} APY, the token’s own`
            : box.kind === 'convert'
              ? box.cost > 0
                ? `Cost ${pct(box.cost)}`
                : 'Cost not counted'
              : null;

  return (
    <>
      <span className="flex items-center gap-2">
        <Avatar text={initials(title)} src={logoOf(st)} tone="soft" size={28} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium text-ink" title={title}>
            {title}
          </span>
          <span className="flex items-center gap-1.5 text-[12px] text-muted">
            {kind}
            {chain === null ? null : (
              <>
                <span aria-hidden>·</span>
                <ChainMark chainId={chain} name={chainLabel(chain)} size={16} />
                <span className="truncate">{chainLabel(chain)}</span>
              </>
            )}
          </span>
        </span>
      </span>
      <span className="mt-2 flex items-baseline justify-between gap-2">
        <span className="min-w-0 truncate font-mono text-[14px] text-ink tabular-nums">
          {st?.token ? `${units(st.out)} ${st.token.symbol}` : '—'}
        </span>
        <span className="shrink-0 text-[12px] text-muted tabular-nums">
          {st && tokenPrice !== null ? usd(st.out * tokenPrice) : ''}
        </span>
      </span>
      {rate ? (
        <span className="mt-0.5 block truncate text-[12px] text-muted tabular-nums">
          {rate}
          {own ? ' · your rate' : ''}
        </span>
      ) : null}
      {issue ? (
        <span className="mt-1 flex items-center gap-1.5 text-[12px] text-stale" title={issue.text}>
          <TriangleAlert size={13} className="shrink-0" aria-hidden />
          <span className="truncate">{issue.text}</span>
        </span>
      ) : next ? (
        <span className="mt-1 block truncate text-[12px] text-muted tabular-nums">
          {units(next.units)} {st?.token?.symbol}{' '}
          {box.kind === 'deposit' ? 'not used as collateral' : 'free'}
        </span>
      ) : null}
    </>
  );
}

/** The button that puts the money left in a box to use. */
export function NextStep({ p, id, className = '' }: { p: Plan; id: string; className?: string }) {
  const next = nextStep(p, id);
  if (!next) return null;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        p.setPlacing({ from: id, at: null });
      }}
      className={`inline-flex items-center gap-1 text-[13px] whitespace-nowrap text-accent hover:underline ${className}`}
    >
      {next.label}
      <ArrowRight size={14} aria-hidden />
    </button>
  );
}
