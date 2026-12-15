'use client';

import { Search } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { FilterMenus, type Menu } from '../filter-menus';
import { parseAmount } from './figures';
import { chainLogo, providerLogo } from '@/lib/logos';

export interface LeverageParams {
  lev: string;
  basis: string;
  borrow: string;
  protocol: string;
  chain: string;
  q: string;
  /** Your own money in dollars, whole number as text; '' when not set. */
  amt: string;
}

export const LEVERAGE_VALUES = ['1.5', '2', '3', '4', '5', 'max'];

export const DEFAULT_PARAMS: LeverageParams = {
  lev: '2',
  basis: 'headline',
  borrow: 'worst',
  protocol: '',
  chain: '',
  q: '',
  amt: '',
};

const LEVERAGE: [string, string][] = [
  ['1.5', '1.5×'],
  ['2', '2×'],
  ['3', '3×'],
  ['4', '4×'],
  ['5', '5×'],
  ['max', 'Max'],
];
const BORROW: [string, string][] = [
  ['worst', 'Higher of spot and average'],
  ['spot', 'Spot only'],
];
const BASIS: [string, string][] = [
  ['headline', 'Product headline'],
  ['7d', '7-day price change'],
  ['30d', '30-day price change'],
];

/** Query string with defaults left out, so a shared link only carries what was changed. */
export function toHref(base: string, p: LeverageParams): string {
  const qs = new URLSearchParams();
  for (const k of Object.keys(DEFAULT_PARAMS) as (keyof LeverageParams)[]) {
    if (p[k] && p[k] !== DEFAULT_PARAMS[k]) qs.set(k, p[k]);
  }
  const s = qs.toString();
  return s ? `${base}?${s}` : base;
}

export function Controls({
  base,
  params,
  chains,
  protocols,
  counts,
}: {
  base: string;
  params: LeverageParams;
  chains: { id: number; label: string }[];
  protocols: { id: string; label: string }[];
  /** Rows each option would leave, given the other filters. */
  counts: { protocol: Record<string, number>; chain: Record<string, number> };
}) {
  const router = useRouter();
  const path = usePathname();
  const [text, setText] = useState(params.q);
  // Follow the URL when it changes from elsewhere (reset, back button): adjust during render.
  const [seen, setSeen] = useState(params.q);
  if (seen !== params.q) {
    setSeen(params.q);
    setText(params.q);
  }

  // The amount works the same way: typed freely, stored in the URL as whole dollars.
  const [amount, setAmount] = useState(params.amt);
  const [seenAmt, setSeenAmt] = useState(params.amt);
  if (seenAmt !== params.amt) {
    setSeenAmt(params.amt);
    // Only when the URL says something else than the box (reset, back button): never rewrite
    // what is being typed ("1.5" while "1.5m" is on its way).
    if (String(parseAmount(amount) ?? '') !== params.amt) setAmount(params.amt);
  }
  const parsed = parseAmount(amount);
  const amountBad = amount.trim() !== '' && parsed === null;
  useEffect(() => {
    const next = parsed === null ? '' : String(parsed);
    if (amountBad || next === params.amt) return;
    const t = setTimeout(
      () => router.replace(toHref(path, { ...params, amt: next }), { scroll: false }),
      400,
    );
    return () => clearTimeout(t);
  }, [parsed, amountBad, params, path, router]);

  // Typing updates the URL after a short pause, so a link to the page keeps the search.
  useEffect(() => {
    if (text === params.q) return;
    const t = setTimeout(
      () => router.replace(toHref(path, { ...params, q: text.trim() }), { scroll: false }),
      250,
    );
    return () => clearTimeout(t);
  }, [text, params, path, router]);

  const href = (patch: Partial<LeverageParams>) => toHref(base, { ...params, ...patch });
  const menus: Menu[] = [
    {
      key: 'basis',
      label: 'Collateral APY',
      allLabel: null,
      clear: null,
      defaultValue: DEFAULT_PARAMS.basis,
      options: BASIS.map(([value, label]) => ({
        value,
        label,
        href: href({ basis: value }),
        count: undefined as unknown as number,
      })),
    },
    {
      key: 'borrow',
      label: 'Borrow rate',
      allLabel: null,
      clear: null,
      defaultValue: DEFAULT_PARAMS.borrow,
      options: BORROW.map(([value, label]) => ({
        value,
        label,
        href: href({ borrow: value }),
        count: undefined as unknown as number,
      })),
    },
    {
      key: 'protocol',
      label: 'Protocol',
      allLabel: 'All protocols',
      clear: href({ protocol: '' }),
      options: protocols.map((p) => ({
        value: p.id,
        label: p.label,
        logo: providerLogo(p.id),
        href: href({ protocol: p.id }),
        count: counts.protocol[p.id] ?? 0,
      })),
    },
    {
      key: 'chain',
      label: 'Chain',
      allLabel: 'All chains',
      clear: href({ chain: '' }),
      options: chains.map((c) => ({
        value: String(c.id),
        label: c.label,
        logo: chainLogo(c.id),
        href: href({ chain: String(c.id) }),
        count: counts.chain[String(c.id)] ?? 0,
      })),
    },
  ];

  const active = Object.keys(DEFAULT_PARAMS).some(
    (k) =>
      k !== 'q' &&
      k !== 'amt' &&
      params[k as keyof LeverageParams] !== DEFAULT_PARAMS[k as keyof LeverageParams],
  );
  const [basisMenu, borrowMenu, protocolMenu, chainMenu] = menus;
  const cell = 'px-4 py-3 sm:px-5 lg:px-7';
  return (
    <>
      {/* Which markets: search and filters. */}
      <div className={`flex flex-wrap items-center gap-x-3 gap-y-3 border-b border-rule ${cell}`}>
        <label className="relative w-full md:order-last md:ml-auto md:w-[320px]">
          <span className="sr-only">Search collateral, borrow asset or protocol</span>
          <Search
            size={14}
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-faint"
          />
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Search collateral, borrow asset, protocol"
            className="h-11 w-full rounded-full border border-rule bg-surface pr-4 pl-9 text-[16px] text-ink outline-none placeholder:text-faint focus:border-s3 md:h-8 md:text-[13px]"
          />
        </label>
        <FilterMenus
          menus={[protocolMenu!, chainMenu!]}
          selected={{ protocol: params.protocol, chain: params.chain }}
          reset={active ? href({ ...DEFAULT_PARAMS, q: params.q, amt: params.amt }) : null}
        />
      </div>
      {/* How net APY is worked out: the loop's inputs. */}
      <div
        role="group"
        aria-label="Calculation"
        className={`flex flex-wrap items-center gap-x-3 gap-y-3 border-b border-rule bg-wash ${cell}`}
      >
        <span className="w-full text-[13px] text-muted md:w-auto">Calculated at</span>
        <div
          className="flex rounded-full border border-rule bg-surface p-0.5"
          aria-label="Leverage"
        >
          {LEVERAGE.map(([value, label]) => {
            const on = params.lev === value;
            return (
              <Link
                key={value}
                href={href({ lev: value })}
                replace
                scroll={false}
                aria-current={on ? 'true' : undefined}
                className={`flex h-10 min-w-11 items-center justify-center rounded-full px-2.5 text-[14px] tabular-nums transition-colors duration-150 motion-reduce:transition-none md:h-7 md:min-w-0 md:text-[13px] ${on ? 'bg-ink text-white' : 'text-muted hover:text-ink'}`}
              >
                {label}
              </Link>
            );
          })}
        </div>
        <FilterMenus
          menus={[basisMenu!, borrowMenu!]}
          selected={{ basis: params.basis, borrow: params.borrow }}
          reset={null}
        />
        <label className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 md:w-auto">
          <span className="text-[13px] text-muted">Your amount</span>
          <span className="relative">
            <span
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-[16px] text-faint md:text-[13px]"
            >
              $
            </span>
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 250k"
              aria-invalid={amountBad || undefined}
              aria-describedby="leverage-amount-help"
              className={`h-11 w-36 rounded-full border bg-surface pr-4 pl-7 text-[16px] text-ink tabular-nums outline-none placeholder:text-faint focus:border-s3 md:h-8 md:w-32 md:text-[13px] ${amountBad ? 'border-stale' : 'border-rule'}`}
            />
          </span>
          <span id="leverage-amount-help" className="text-[12px] text-faint">
            {amountBad
              ? 'Type dollars, like 250000 or 250k.'
              : 'Each row then shows the borrow it needs.'}
          </span>
        </label>
      </div>
    </>
  );
}
