'use client';

import { Search, TriangleAlert } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Avatar, Pill } from '@/components/ui';
import { asOfLabel } from '@/lib/as-of';
import { byApy, byTvl } from '@/lib/asset-routes';
import { chainLabel, initials, pct, usd } from '@/lib/format';
import type { Catalog } from '@/lib/strategy/catalog';
import type { Loop, Pair, Place, Token } from '@/lib/strategy/model';
import { Choice, INPUT, NumberField } from './fields';
import { Sheet } from './sheet';
import { onChain, units } from './text';
import { TokenPicker } from './token-picker';

export type Pick =
  | { kind: 'deposit'; place: Place }
  | { kind: 'borrow'; pair: Pair }
  | { kind: 'loop'; loop: Loop }
  | { kind: 'convert'; token: Token }
  | { kind: 'hold' };

type Tab = 'deposit' | 'borrow' | 'loop' | 'convert' | 'hold';
const TAB_LABEL: Record<Tab, string> = {
  deposit: 'Deposit',
  borrow: 'Borrow',
  loop: 'Loop',
  convert: 'Swap or move',
  hold: 'Hold',
};
const SHOWN = 30;

/**
 * Where an amount can go: every matching place in the data, none marked as better. The order is
 * the reader's choice of rate or size; what does not fit stays listed with how much is missing.
 */
export function PlacePicker({
  cat,
  token,
  amount,
  from,
  onPick,
  onClose,
}: {
  cat: Catalog;
  token: Token;
  amount: { units: number; usd: number };
  /** A deposit: its money stays there, so only loans against it are offered. */
  from: Place | null;
  onPick: (p: Pick) => void;
  onClose: () => void;
}) {
  const places = from ? [] : cat.placesFor(token.key);
  const pairs = from ? cat.pairsForPlace(from) : cat.pairsFor(token.key);
  const loops = from ? [] : cat.loopsFor(token.key);
  const counts: Partial<Record<Tab, number>> = {
    deposit: places.length,
    borrow: pairs.length,
    loop: loops.length,
  };
  const tabs = (from ? ['borrow'] : ['deposit', 'borrow', 'loop', 'convert', 'hold']) as Tab[];
  const [tab, setTab] = useState<Tab>(
    from ? 'borrow' : places.length ? 'deposit' : pairs.length ? 'borrow' : 'convert',
  );
  const [q, setQ] = useState('');
  const [order, setOrder] = useState<'rate' | 'size'>('rate');
  const [all, setAll] = useState(false);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const match = (...text: (string | undefined)[]) => {
    const t = text.join(' ').toLowerCase();
    return words.every((w) => t.includes(w));
  };
  const name = (key: string) => cat.tokens.get(key)?.symbol ?? key;

  const rows: { key: string; node: ReactNode }[] =
    tab === 'deposit'
      ? places
          .filter((p) => match(p.name, p.detail))
          .toSorted(order === 'rate' ? byApy : byTvl)
          .map((p) => ({
            key: p.id,
            node: (
              <Row
                onClick={() => onPick({ kind: 'deposit', place: p })}
                logo={p.logo}
                title={p.name}
                detail={[p.detail, p.access, p.exit ? `Exit: ${p.exit.label}` : null]}
                rate={pct(p.apy)}
                badge={p.apyLabel}
                size={p.tvlUsd === null ? null : `${usd(p.tvlUsd)} inside`}
                warn={
                  p.roomUsd !== null && amount.usd > p.roomUsd
                    ? `Room for ${usd(p.roomUsd)}, ${usd(amount.usd - p.roomUsd)} does not fit`
                    : p.unranked
                }
                source={p.source}
                asOf={p.asOf}
              />
            ),
          }))
      : tab === 'borrow'
        ? pairs
            .filter((p) => match(name(p.loan), p.venue, p.eMode ?? ''))
            .toSorted((a, b) =>
              order === 'rate'
                ? a.borrowApy - b.borrowApy || b.availableUsd - a.availableUsd
                : b.availableUsd - a.availableUsd,
            )
            .map((p) => ({
              key: p.id,
              node: (
                <Row
                  onClick={() => onPick({ kind: 'borrow', pair: p })}
                  logo={cat.tokens.get(p.loan)?.logo ?? null}
                  title={`${name(p.loan)} on ${p.venue}`}
                  detail={[
                    `Up to ${pct(p.maxLtv, 1)} of the collateral`,
                    `liquidation at ${pct(p.liqLtv, 1)}`,
                    p.eMode ? `e-mode: ${p.eMode}` : null,
                  ]}
                  rate={pct(p.borrowApy)}
                  badge="Interest, spot"
                  size={`${usd(p.availableUsd)} to borrow`}
                  warn={p.availableUsd < 1000 ? 'Almost nothing left to borrow now' : null}
                  source={p.source}
                  asOf={p.asOf}
                />
              ),
            }))
        : tab === 'loop'
          ? loops
              .filter((l) => match(l.name, l.detail))
              .toSorted((a, b) =>
                order === 'rate'
                  ? (b.collateralApy ?? -1) - (a.collateralApy ?? -1)
                  : b.availableUsd - a.availableUsd,
              )
              .map((l) => ({
                key: l.id,
                node: (
                  <Row
                    onClick={() => onPick({ kind: 'loop', loop: l })}
                    logo={l.logo}
                    title={l.name}
                    detail={[
                      `Borrows at ${pct(l.borrowApy)}`,
                      `up to ${pct(l.maxLtv, 1)} LTV`,
                      l.exit ? `Exit: ${l.exit.label}` : null,
                    ]}
                    rate={pct(l.collateralApy)}
                    badge="Before borrowing"
                    size={`${usd(l.availableUsd)} to borrow`}
                    warn={null}
                    source={l.source}
                    asOf={l.asOf}
                  />
                ),
              }))
          : [];
  const total = rows.length;
  const listTab = tab === 'deposit' || tab === 'borrow' || tab === 'loop';

  return (
    <Sheet
      title={
        from
          ? `Borrow against ${from.name}`
          : `Where ${amount.units > 0 ? `${units(amount.units)} ` : ''}${token.symbol} can go`
      }
      subtitle={
        from
          ? `${units(amount.units)} ${token.symbol} deposited and not yet used as collateral`
          : amount.units > 0
            ? `${onChain(token)}${amount.usd > 0 ? `, about ${usd(amount.usd)}` : ''}`
            : `Nothing is left in this box, so the new arrow starts at 0%`
      }
      onClose={onClose}
    >
      {tabs.length > 1 ? (
        <div
          className="grid shrink-0 grid-cols-6 gap-1 px-4 pb-3 sm:flex sm:px-6"
          role="group"
          aria-label="What to do"
        >
          {tabs.map((t, i) => (
            <button
              key={t}
              type="button"
              aria-pressed={t === tab}
              onClick={() => {
                setTab(t);
                setAll(false);
              }}
              className={`flex h-11 items-center justify-center gap-1.5 rounded-full border px-3.5 text-[13px] whitespace-nowrap transition-[color,background-color,border-color,scale] duration-150 active:scale-[0.96] md:h-9 ${
                i < 3 ? 'col-span-2' : 'col-span-3'
              } ${t === tab ? 'border-ink bg-ink text-surface' : 'border-rule text-ink hover:border-s3'}`}
            >
              {TAB_LABEL[t]}
              {counts[t] === undefined ? null : (
                <span className={`tabular-nums ${t === tab ? 'text-surface/70' : 'text-muted'}`}>
                  {counts[t]}
                </span>
              )}
            </button>
          ))}
        </div>
      ) : null}

      {listTab ? (
        <>
          <div className="flex shrink-0 flex-col gap-2 px-4 pb-3 sm:flex-row sm:px-6">
            <span className="relative flex-1">
              <Search
                size={16}
                aria-hidden
                className="absolute top-[14px] left-4 text-faint md:top-3"
              />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Name, protocol or curator"
                aria-label="Search places"
                autoComplete="off"
                className={`${INPUT} pl-11`}
              />
            </span>
            <Choice
              label="Order"
              value={order}
              onChange={setOrder}
              options={[
                { value: 'rate', label: tab === 'borrow' ? 'Lowest interest' : 'Highest APY' },
                { value: 'size', label: tab === 'deposit' ? 'Largest size' : 'Most to borrow' },
              ]}
            />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-rule">
            <ul>
              {(all ? rows : rows.slice(0, SHOWN)).map((r) => (
                <li key={r.key}>{r.node}</li>
              ))}
            </ul>
            {!all && total > SHOWN ? (
              <button
                type="button"
                onClick={() => setAll(true)}
                className="flex min-h-11 w-full items-center px-4 text-left text-[14px] text-accent hover:underline sm:px-6"
              >
                Show all {total}
              </button>
            ) : null}
            {total === 0 ? (
              <p className="px-4 py-6 text-[14px] text-muted sm:px-6">
                {q
                  ? `Nothing in our data matches “${q}”.`
                  : tab === 'borrow'
                    ? `No market we read takes ${from ? `a deposit in ${from.name}` : onChain(token)} as collateral.`
                    : tab === 'loop'
                      ? `No loop on our leveraged-yield list starts from ${onChain(token)}.`
                      : `No place in our data takes ${onChain(token)}. Swap it or move it to another chain.`}
              </p>
            ) : null}
            <p className="px-4 py-4 text-[12px] text-muted sm:px-6">
              {tab === 'deposit'
                ? `Places in our data that take ${onChain(token)}. The badge says how each rate is measured. Rewards are not in the rate.`
                : tab === 'borrow'
                  ? 'Aave, SparkLend, Tydro, Compound v3, Curvance and Euler markets we read, and the Morpho markets that use a product we track. Interest is the rate now and changes with use.'
                  : 'From the leveraged yield page. The rate shown is what the product earns before borrowing; set the number of repeats on the box.'}
            </p>
          </div>
        </>
      ) : tab === 'convert' ? (
        <>
          <p className="shrink-0 px-4 pb-3 text-[13px] text-muted sm:px-6">
            Pick what comes out. The box uses our price; a swap or bridge cost is counted only if
            you type one.
          </p>
          <TokenPicker
            cat={cat}
            without={token.key}
            startWith={(t) => t.symbol === token.symbol || t.chain === token.chain}
            onPick={(t) => onPick({ kind: 'convert', token: t })}
          />
        </>
      ) : (
        <div className="px-4 pb-6 sm:px-6">
          <p className="text-[14px] text-muted">
            The money stays in {token.symbol}
            {token.product?.apy != null
              ? ` and earns what the token itself earns (${pct(token.product.apy)})`
              : ' and earns nothing'}
            . Use it to set an amount aside on purpose.
          </p>
          <button
            type="button"
            onClick={() => onPick({ kind: 'hold' })}
            className="mt-4 inline-flex h-11 items-center rounded-full bg-ink px-5 text-[14px] font-medium text-surface transition-transform duration-150 active:scale-[0.96]"
          >
            Hold {token.symbol}
          </button>
        </div>
      )}
    </Sheet>
  );
}

function Row({
  onClick,
  logo,
  title,
  detail,
  rate,
  badge,
  size,
  warn,
  source,
  asOf,
}: {
  onClick: () => void;
  logo: string | null;
  title: string;
  detail: (string | null)[];
  rate: string;
  badge: string | null;
  size: string | null;
  warn: string | null;
  source: string;
  asOf: string | null;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-start gap-3 border-b border-rule px-4 py-3 text-left transition-colors duration-150 hover:bg-wash sm:px-6"
    >
      <Avatar text={initials(title)} src={logo} tone="soft" size={28} />
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-medium wrap-anywhere text-ink">{title}</span>
        <span className="block text-[12px] text-muted">{detail.filter(Boolean).join(' · ')}</span>
        <span className="block text-[12px] text-faint">
          {source}, {asOfLabel(asOf) || 'date not stated'}
        </span>
        {warn ? (
          <span className="mt-1 flex items-start gap-1.5 text-[12px] text-stale">
            <TriangleAlert size={13} className="mt-0.5 shrink-0" aria-hidden />
            {warn.charAt(0).toUpperCase() + warn.slice(1)}
          </span>
        ) : null}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1 text-right">
        <span className="font-mono text-[14px] text-ink tabular-nums">{rate}</span>
        {badge ? <Pill tone="muted">{badge}</Pill> : null}
        {size ? <span className="text-[12px] text-muted tabular-nums">{size}</span> : null}
      </span>
    </button>
  );
}

/** The first box: a token and how much of it. */
export function StartPicker({
  cat,
  onPick,
  onClose,
}: {
  cat: Catalog;
  onPick: (t: Token, amount: number) => void;
  onClose: () => void;
}) {
  const [token, setToken] = useState<Token | null>(null);
  const [amount, setAmount] = useState<number | null>(null);
  return (
    <Sheet
      title="Money you start with"
      subtitle={token ? `Amount of ${onChain(token)}` : 'Pick the token you hold'}
      onClose={onClose}
    >
      {token ? (
        <form
          className="flex flex-col gap-4 px-4 pb-6 sm:px-6"
          onSubmit={(e) => {
            e.preventDefault();
            if (amount) onPick(token, amount);
          }}
        >
          <div className="flex items-center gap-3">
            <Avatar text={initials(token.symbol)} src={token.logo} tone="soft" size={36} />
            <span className="min-w-0 flex-1 text-[14px] text-ink">
              {token.symbol}
              <span className="block text-[13px] text-muted">{chainLabel(token.chain)}</span>
            </span>
            <button
              type="button"
              onClick={() => setToken(null)}
              className="min-h-11 px-2 text-[14px] text-accent hover:underline"
            >
              Change
            </button>
          </div>
          <NumberField
            autoFocus
            label={`Amount of ${token.symbol}`}
            value={amount}
            onChange={setAmount}
            empty
            max={1e12}
            suffix={token.symbol}
            placeholder={token.family === 'USD' ? '1,000,000' : '10'}
          />
          <p className="-mt-2 min-h-5 text-[13px] text-muted tabular-nums">
            {amount && token.usd
              ? `About ${usd(amount * token.usd)} (${token.priceSource}, ${asOfLabel(token.priceAt) || 'date not stated'})`
              : token.usd === null
                ? 'We hold no USD price for this token: type one under Prices.'
                : ''}
          </p>
          <button
            type="submit"
            disabled={!amount}
            className="inline-flex h-11 items-center justify-center rounded-full bg-ink px-5 text-[14px] font-medium text-surface transition-transform duration-150 active:scale-[0.96] disabled:bg-s3 sm:self-start"
          >
            Add to the board
          </button>
        </form>
      ) : (
        <TokenPicker cat={cat} onPick={setToken} />
      )}
    </Sheet>
  );
}
