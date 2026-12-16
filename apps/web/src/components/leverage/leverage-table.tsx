'use client';

import { HIGH_UTILIZATION, UtilizationRing } from '@/components/utilization-ring';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { CHAIN_SHORT, chainLabel, date, pct, usd } from '@/lib/format';
import type { LeverageRow } from '@/lib/leverage';
import { MetricLabel } from '../metric-label';
import { fmtApy } from '../markets/format';
import { SortTh, useSort, type SortValue } from '../sortable';
import { PLATFORM_SHORT, PlatformMark } from '../markets/platform';
import { ChainTag } from '../ui';
import { Controls, DEFAULT_PARAMS, LEVERAGE_VALUES, type LeverageParams } from './controls';
import {
  figures,
  fmtX,
  groupOf,
  NO_LIQUIDITY_USD,
  parseAmount,
  sizeFit,
  stepLeverage,
  unusableReason,
  USABLE_LIQUIDITY_USD,
  type BorrowMode,
  type Figures,
  type Group,
} from './figures';
import { PairMark } from './pair-mark';

/** A row with its figures at the page's leverage. Order and grouping use these, never a row's own override. */
interface Shown extends LeverageRow {
  f: Figures;
  reason: string | null;
  group: Group;
}

type Col =
  | 'pair'
  | 'category'
  | 'market'
  | 'net'
  | 'leverage'
  | 'collateral'
  | 'borrow'
  | 'ltv'
  | 'buffer'
  | 'drawdown'
  | 'available'
  | 'invest';

const ACCESSORS: Record<Col, (r: Shown) => SortValue> = {
  pair: (r) => `${r.collateral.symbol} / ${r.loan.symbol}`,
  category: (r) => r.collateral.category,
  market: (r) => `${r.protocolLabel} ${chainLabel(r.chainId)}`,
  net: (r) => r.f.net,
  leverage: (r) => r.f.leverage,
  collateral: (r) => r.f.collateralApyUsed,
  borrow: (r) => r.f.borrowUsed,
  ltv: (r) => r.maxLtv,
  buffer: (r) => r.f.buffer,
  drawdown: (r) => r.drawdown?.depth,
  available: (r) => r.availableUsd,
  invest: (r) => r.f.maxInvest,
};

/** APY with a real minus sign: a negative net APY is a fact the table must show plainly. */
const apy = (v: number | null) => (v === null ? '—' : v < 0 ? `−${fmtApy(-v)}` : fmtApy(v));
const utc = (iso: string) => `${iso.slice(0, 16).replace('T', ' ')} UTC`;
const dash = <span className="text-faint">—</span>;

function readParams(sp: URLSearchParams): LeverageParams {
  const get = (k: keyof LeverageParams) => sp.get(k) ?? DEFAULT_PARAMS[k];
  const lev = get('lev');
  const basis = get('basis');
  return {
    lev: LEVERAGE_VALUES.includes(lev) ? lev : DEFAULT_PARAMS.lev,
    borrow: get('borrow') === 'spot' ? 'spot' : 'worst',
    basis: ['headline', '7d', '30d'].includes(basis) ? basis : DEFAULT_PARAMS.basis,
    protocol: get('protocol'),
    chain: get('chain'),
    q: get('q'),
    amt: parseAmount(get('amt')) === null ? '' : String(parseAmount(get('amt'))),
  };
}

const matches = (r: LeverageRow, q: string) =>
  `${r.collateral.symbol} ${r.collateral.productName} ${r.loan.symbol} ${r.protocolLabel} ${chainLabel(r.chainId)}`
    .toLowerCase()
    .includes(q.toLowerCase());

export function LeverageTable({
  rows,
  venues,
  notice,
}: {
  rows: LeverageRow[];
  /** "Morpho 12, Euler 4", after the count. */
  venues?: string;
  /** A stale-source warning, shown right above the numbers it concerns. */
  notice?: ReactNode;
}) {
  const sp = useSearchParams();
  const params = useMemo(() => readParams(new URLSearchParams(sp.toString())), [sp]);

  const mode = params.borrow as BorrowMode;
  const globalChoice = params.lev === 'max' ? 'max' : Number(params.lev);

  const shown = useMemo(
    () =>
      rows
        .filter(
          (r) =>
            (!params.protocol || r.protocol === params.protocol) &&
            (!params.chain || String(r.chainId) === params.chain) &&
            (!params.q || matches(r, params.q)),
        )
        .map((r): Shown => {
          const f = figures(r, globalChoice, params.basis, mode);
          return Object.assign({}, r, { f, reason: unusableReason(r, f), group: groupOf(r, f) });
        }),
    [rows, params, globalChoice, mode],
  );

  // Neutral default order: the most liquidity to borrow first, not the highest APY.
  const sort = useSort<Shown, Col>(shown, ACCESSORS, { key: 'available', dir: 'desc' });
  // Usable rows first in the user's order, the rest after them in the same order.
  // Under an APY ordering, collateral whose NAV is below its 90-day high goes after the rest.
  const byApy = sort.key === 'net' || sort.key === 'collateral';
  const usable = sort.rows
    .filter((r) => r.group === 'usable')
    .toSorted((a, b) =>
      byApy
        ? Number(a.collateral.belowHigh !== undefined) -
          Number(b.collateral.belowHigh !== undefined)
        : 0,
    );
  const unusable = sort.rows.filter((r) => r.group === 'thin');
  const noApy = sort.rows.filter((r) => r.group === 'no-apy');
  const noLiquidity = sort.rows.filter((r) => r.group === 'no-liquidity');
  const [showEmpty, setShowEmpty] = useState(false);
  const amount = params.amt ? Number(params.amt) : null;

  // Per-row leverage, kept only for the global choice it was made under.
  const [own, setOwn] = useState<{ lev: string; map: Record<string, number> }>({
    lev: params.lev,
    map: {},
  });
  const overrides = own.lev === params.lev ? own.map : {};
  const setRowLeverage = (id: string, value: number | null) =>
    setOwn((prev) => {
      const map = { ...(prev.lev === params.lev ? prev.map : {}) };
      if (value === null) delete map[id];
      else map[id] = value;
      return { lev: params.lev, map };
    });

  // Filter counts: what each option would leave, with the other filters applied.
  const counts = useMemo(() => {
    const base = (omit: 'protocol' | 'chain') =>
      rows.filter(
        (r) =>
          (omit === 'protocol' || !params.protocol || r.protocol === params.protocol) &&
          (omit === 'chain' || !params.chain || String(r.chainId) === params.chain) &&
          (!params.q || matches(r, params.q)),
      );
    const tally = (list: LeverageRow[], key: (r: LeverageRow) => string) => {
      const out: Record<string, number> = {};
      for (const r of list) out[key(r)] = (out[key(r)] ?? 0) + 1;
      return out;
    };
    return {
      protocol: tally(base('protocol'), (r) => r.protocol),
      chain: tally(base('chain'), (r) => String(r.chainId)),
    };
  }, [rows, params]);

  const chains = useMemo(
    () => [...new Set(rows.map((r) => r.chainId))].map((id) => ({ id, label: chainLabel(id) })),
    [rows],
  );
  const protocols = useMemo(
    () => [
      ...new Map(
        // One menu entry per platform: Aave rows carry their pool's name ("Aave v3 Core").
        rows.map((r) => [r.protocol, { id: r.protocol, label: PLATFORM_SHORT[r.protocol] }]),
      ).values(),
    ],
    [rows],
  );

  const head = 'px-3 @min-[1320px]:px-2 py-3 font-medium whitespace-nowrap';
  return (
    <>
      <Controls
        base="/leveraged-yield"
        params={params}
        chains={chains}
        protocols={protocols}
        counts={counts}
      />
      {/* The result: how many, in what order. */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-5 lg:px-7">
        <div className="min-w-0 text-[13px] text-muted">
          <p className="tabular-nums">
            <span className="text-ink">
              {shown.length} of {rows.length} markets
            </span>
            {params.q ? ` matching “${params.q}”` : ''}
            {venues ? ` · ${venues}` : ''}
          </p>
          {notice ? <p className="mt-0.5">{notice}</p> : null}
          {params.lev === 'max' ? (
            <p className="mt-0.5">
              Max leverage on Morpho is the LLTV itself, so those rows have no liquidation buffer.
            </p>
          ) : null}
        </div>
        <div
          role="group"
          aria-label="Order"
          className="flex flex-wrap items-center gap-x-2 gap-y-1"
        >
          <span className="text-[13px] whitespace-nowrap text-muted">Order by</span>
          <div className="flex rounded-full border border-rule bg-surface p-0.5">
            {(
              [
                ['available', 'Most liquidity'],
                ['buffer', 'Highest buffer'],
                ['net', 'Net APY'],
              ] as const
            ).map(([k, label]) => {
              const on = sort.key === k && sort.dir === 'desc';
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    // Numeric columns sort high to low on the first press.
                    if (!on) sort.toggle(k);
                  }}
                  className={`flex h-11 items-center justify-center rounded-full px-3 text-[14px] whitespace-nowrap transition-colors duration-150 motion-reduce:transition-none md:h-7 md:text-[13px] ${on ? 'bg-ink text-white' : 'text-muted hover:text-ink'}`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      {shown.length === 0 ? (
        <div className="border-t border-rule px-4 py-16 text-center sm:px-5 lg:px-7">
          <p className="text-[15px] text-ink">No markets match these filters</p>
          <Link
            href="/leveraged-yield"
            className="mt-3 inline-block text-[14px] text-accent hover:underline"
          >
            Clear all filters
          </Link>
        </div>
      ) : (
        // No sideways scroll: columns drop by the card's width and fold into the pair's muted lines.
        // Order of going: category and exit, max investment, available, collateral APY, drawdown,
        // market, LTV, buffer, borrow APY, leverage. Net APY always stays.
        <div className="@container">
          <table className="w-full text-[14px]">
            <thead>
              <tr className="border-y border-rule bg-wash text-left align-bottom text-[13px] text-muted">
                <SortTh
                  sort={sort}
                  k="pair"
                  className="py-3 pr-3 pl-4 font-medium whitespace-nowrap sm:pl-5 lg:pl-7"
                >
                  Collateral / borrow
                </SortTh>
                <SortTh
                  sort={sort}
                  k="category"
                  className={`hidden @min-[1500px]:table-cell ${head}`}
                >
                  Category and exit
                </SortTh>
                <SortTh
                  sort={sort}
                  k="market"
                  className={`hidden @min-[1020px]:table-cell ${head}`}
                >
                  Market
                </SortTh>
                <SortTh sort={sort} k="net" metric align="end" className={`${head} text-right`}>
                  <MetricLabel id="leveraged-net-apy" align="end">
                    Net APY
                  </MetricLabel>
                </SortTh>
                <SortTh
                  sort={sort}
                  k="leverage"
                  align="end"
                  className={`hidden @min-[700px]:table-cell ${head} text-right`}
                >
                  Leverage
                </SortTh>
                <SortTh
                  sort={sort}
                  k="collateral"
                  align="end"
                  className={`hidden @min-[1220px]:table-cell ${head} text-right`}
                >
                  Collateral APY
                </SortTh>
                <SortTh
                  sort={sort}
                  k="borrow"
                  metric
                  align="end"
                  className={`hidden @min-[780px]:table-cell ${head} text-right`}
                >
                  <MetricLabel id="borrow-apy" align="end">
                    Borrow APY
                  </MetricLabel>
                </SortTh>
                <SortTh
                  sort={sort}
                  k="ltv"
                  align="end"
                  title="The most you can borrow against the collateral. Where liquidation starts at a higher LTV, the second line gives it."
                  className={`hidden @min-[940px]:table-cell ${head} text-right`}
                >
                  LTV
                </SortTh>
                <SortTh
                  sort={sort}
                  k="buffer"
                  metric
                  align="end"
                  className={`hidden @min-[860px]:table-cell ${head} text-right`}
                >
                  <MetricLabel id="liquidation-buffer" align="end">
                    Liq. buffer
                  </MetricLabel>
                </SortTh>
                <SortTh
                  sort={sort}
                  k="drawdown"
                  metric
                  align="end"
                  className={`hidden @min-[1120px]:table-cell ${head} text-right`}
                >
                  <MetricLabel id="worst-drawdown" align="end">
                    Worst drawdown (NAV)
                  </MetricLabel>
                </SortTh>
                <SortTh
                  sort={sort}
                  k="available"
                  metric
                  align="end"
                  className={`hidden @min-[1350px]:table-cell ${head} text-right`}
                >
                  <MetricLabel id="available-to-borrow" align="end">
                    Available to borrow
                  </MetricLabel>
                </SortTh>
                <SortTh
                  sort={sort}
                  k="invest"
                  align="end"
                  title="The most of your own money this market can take at the leverage shown: available to borrow ÷ (L − 1)."
                  className={`hidden @min-[1420px]:table-cell ${head} pr-3 text-right`}
                >
                  Max investment
                </SortTh>
              </tr>
            </thead>
            <tbody>
              {usable.map((r) => (
                <Row
                  key={r.id}
                  r={r}
                  basis={params.basis}
                  mode={mode}
                  amount={amount}
                  choice={overrides[r.id] ?? globalChoice}
                  own={overrides[r.id] !== undefined}
                  onLeverage={(v) => setRowLeverage(r.id, v)}
                />
              ))}
              {unusable.length > 0 ? (
                <GroupHead>
                  <span className="font-mono text-ink tabular-nums">{unusable.length}</span>{' '}
                  {unusable.length === 1 ? 'market' : 'markets'} below, each under{' '}
                  {usd(USABLE_LIQUIDITY_USD)} available to borrow or with a net APY that is not
                  positive at {params.lev === 'max' ? 'max' : fmtX(Number(params.lev))} leverage.
                  Shown for completeness.
                </GroupHead>
              ) : null}
              {unusable.map((r) => (
                <Row
                  key={r.id}
                  r={r}
                  basis={params.basis}
                  mode={mode}
                  amount={amount}
                  choice={overrides[r.id] ?? globalChoice}
                  own={overrides[r.id] !== undefined}
                  onLeverage={(v) => setRowLeverage(r.id, v)}
                />
              ))}
              {noApy.length > 0 ? (
                <GroupHead>
                  <span className="text-ink">No collateral APY</span>:{' '}
                  <span className="font-mono text-ink tabular-nums">{noApy.length}</span>{' '}
                  {noApy.length === 1 ? 'market' : 'markets'} whose collateral has no{' '}
                  {params.basis === '7d'
                    ? '7-day price change'
                    : params.basis === '30d'
                      ? '30-day price change'
                      : 'headline APY'}{' '}
                  we can state, so there is no net APY to show or rank. The borrow side is shown;
                  each row says why the APY is missing.
                </GroupHead>
              ) : null}
              {noApy.map((r) => (
                <Row
                  key={r.id}
                  r={r}
                  basis={params.basis}
                  mode={mode}
                  amount={amount}
                  choice={overrides[r.id] ?? globalChoice}
                  own={overrides[r.id] !== undefined}
                  onLeverage={(v) => setRowLeverage(r.id, v)}
                />
              ))}
              {noLiquidity.length > 0 ? (
                <GroupHead>
                  <span className="text-ink">No liquidity to borrow now</span>:{' '}
                  <span className="font-mono text-ink tabular-nums">{noLiquidity.length}</span>{' '}
                  {noLiquidity.length === 1 ? 'market has' : 'markets have'} under{' '}
                  {usd(NO_LIQUIDITY_USD)} available to borrow, so nobody can enter the loop there at
                  the snapshot. Not ranked.{' '}
                  <button
                    type="button"
                    aria-expanded={showEmpty}
                    onClick={() => setShowEmpty((v) => !v)}
                    className="-my-2 inline-flex min-h-11 items-center text-accent underline-offset-2 hover:underline md:min-h-0"
                  >
                    {showEmpty ? 'Hide them' : 'Show them'}
                  </button>
                </GroupHead>
              ) : null}
              {showEmpty
                ? noLiquidity.map((r) => (
                    <Row
                      key={r.id}
                      r={r}
                      basis={params.basis}
                      mode={mode}
                      amount={amount}
                      muted
                      choice={overrides[r.id] ?? globalChoice}
                      own={overrides[r.id] !== undefined}
                      onLeverage={(v) => setRowLeverage(r.id, v)}
                    />
                  ))
                : null}
            </tbody>
          </table>
        </div>
      )}
      {/* How the net APY on screen was worked out, under the numbers. */}
      <p className="border-t border-rule px-4 py-3.5 text-[13px] leading-relaxed text-muted sm:px-5 lg:px-7">
        {mode === 'worst'
          ? `Net APY uses the higher of the borrow APY at each market’s snapshot and its stored average (7 days on Morpho, 30 days on Tydro), so a rate that has just dropped does not flatter the result. ${
              rows.some((r) => ['aave', 'spark', 'compound', 'curvance'].includes(r.protocol))
                ? 'Euler, the Aave v3 pools on Ethereum, SparkLend, Compound and Curvance have no stored history, so those rows use the snapshot rate.'
                : 'Euler has no stored history, so those rows use the snapshot rate.'
            }`
          : 'Net APY uses the borrow APY at each market’s snapshot only.'}{' '}
        Collateral APY is a trailing figure; borrow APY on a market near full utilization can move
        within hours.
      </p>
    </>
  );
}

/** A full-width row that names the group of rows under it. */
function GroupHead({ children }: { children: ReactNode }) {
  return (
    <tr className="border-y border-rule bg-wash">
      <td colSpan={12} className="py-3 pr-3 pl-4 text-[13px] text-muted sm:pl-5 lg:pl-7">
        {children}
      </td>
    </tr>
  );
}

const BASIS_LABEL: Record<string, string> = {
  headline: '',
  '7d': '7-day price change, annualised',
  '30d': '30-day price change, annualised',
};

const noFall = (r: LeverageRow) =>
  r.historyDays === null ? 'None in stored history' : `None in ${r.historyDays} days`;
const drawdownText = (r: LeverageRow) =>
  r.drawdown ? (r.drawdown.depth < 0.0005 ? noFall(r) : `−${pct(r.drawdown.depth, 1)}`) : '—';
const historyText = (r: LeverageRow) =>
  r.historyDays === null ? 'NAV-based' : `NAV-based, ${r.historyDays} days of history`;

/** Per-row leverage: step down or up on a 0.5 grid, never above what the market's max LTV allows. */
function LeverageStepper({
  r,
  f,
  own,
  onChange,
}: {
  r: LeverageRow;
  f: Figures;
  own: boolean;
  onChange: (v: number | null) => void;
}) {
  const btn =
    'inline-flex h-11 w-11 items-center justify-center rounded-full border border-rule text-[16px] leading-none text-ink transition-colors duration-150 hover:bg-wash disabled:opacity-35 disabled:hover:bg-transparent motion-reduce:transition-none md:h-7 md:w-7 md:text-[14px]';
  const atTop = f.cap !== null && f.leverage >= f.cap - 1e-9;
  return (
    // Above the row's stretched link, so a tap changes leverage instead of opening the market.
    <span className="relative z-10 inline-flex flex-col items-end gap-0.5 sm:items-start @min-[700px]:items-end">
      <span className="inline-flex items-center gap-1">
        <button
          type="button"
          aria-label={`Lower leverage for ${r.collateral.symbol} / ${r.loan.symbol}`}
          disabled={f.leverage <= 1}
          onClick={() => onChange(stepLeverage(f.leverage, -1, f.cap))}
          className={btn}
        >
          −
        </button>
        <span className="min-w-[4ch] text-center text-ink tabular-nums">{fmtX(f.leverage)}</span>
        <button
          type="button"
          aria-label={`Raise leverage for ${r.collateral.symbol} / ${r.loan.symbol}`}
          disabled={atTop}
          onClick={() => onChange(stepLeverage(f.leverage, 1, f.cap))}
          className={btn}
        >
          +
        </button>
      </span>
      <span
        className="text-[12px] text-faint"
        title={`The most this market lets you borrow to: 1 ÷ (1 − max LTV ${pct(r.maxLtv, 1)}). At the maximum the debt sits at the borrow limit, with ${r.liquidationLtv > r.maxLtv ? 'a small gap before liquidation' : 'no gap before liquidation'}: a small price move against the collateral can liquidate it. Not a target.`}
      >
        {f.cap === null ? 'no max' : `max ${fmtX(f.cap)}`}
        {own ? (
          <>
            {' · '}
            <button
              type="button"
              onClick={() => onChange(null)}
              className="text-accent underline-offset-2 hover:underline"
            >
              reset
            </button>
          </>
        ) : null}
      </span>
    </span>
  );
}

function Row({
  r,
  basis,
  mode,
  amount,
  muted = false,
  choice,
  own,
  onLeverage,
}: {
  r: Shown;
  basis: string;
  mode: BorrowMode;
  /** Your own money, from the amount box; null when none is typed. */
  amount: number | null;
  /** Greyed: a row nobody can enter now. */
  muted?: boolean;
  choice: number | 'max';
  own: boolean;
  onLeverage: (v: number | null) => void;
}) {
  const f = figures(r, choice, basis, mode);
  const fit = sizeFit(amount, f, r.availableUsd);
  const num = 'px-3 @min-[1320px]:px-2 text-right font-mono tabular-nums align-top py-3.5';
  const cellSub = 'mt-0.5 block text-[12px] text-faint';
  const stamp = `As of ${utc(r.asOf)}. Source: ${r.source}.`;
  const capWindow = BASIS_LABEL[basis] || r.headlineWindow;
  const util = r.utilization === null ? null : pct(r.utilization, 0);
  const avg = r.borrowAvg;
  const avgLabel = avg ? `${Math.round(avg.days)}-day avg` : null;
  const borrowTitle = avg
    ? `Spot is the rate at the snapshot. The average is the ${avg.basis}, as of ${utc(avg.asOf)}. ${f.borrowBasis === 'average' ? 'The average is higher, so net APY uses it.' : mode === 'spot' ? 'Net APY uses spot.' : 'Spot is higher, so net APY uses it.'} Excludes incentives. ${stamp}`
    : `Spot only: we store no borrow rate history for this market. Net APY uses the snapshot rate, excluding incentives. ${stamp}`;
  const breakEvenTitle =
    f.breakEven === null
      ? 'Needs leverage above 1× and a collateral APY.'
      : `The borrow APY at which net APY on your equity is 0 at ${fmtX(f.leverage)}: collateral APY × L ÷ (L − 1) = ${pct(f.collateralApyUsed)} × ${f.leverage.toFixed(2)} ÷ ${(f.leverage - 1).toFixed(2)}. A borrow rate above it makes the loop lose money at this leverage.`;
  // One list feeds the inline line (each fact leaves it at the width its own column appears)
  // and the toggle on phones.
  const availableValue = (
    <>
      {usd(r.availableUsd)}
      {r.totalSuppliedUsd === null ? '' : ` of ${usd(r.totalSuppliedUsd)}`}
      {util ? (
        <span className={(r.utilization ?? 0) >= HIGH_UTILIZATION ? 'text-stale' : undefined}>
          {` · ${util} utilized`}
        </span>
      ) : null}
    </>
  );
  const facts: { label: string; value: ReactNode; inline: ReactNode; hide: string }[] = [
    {
      label: 'Category',
      value: `${r.collateral.category}${r.exit ? ` · ${r.exit}` : ''}`,
      inline: `${r.collateral.category}${r.exit ? ` · ${r.exit}` : ''}`,
      hide: '@min-[1500px]:hidden',
    },
    {
      label: 'Borrow APY',
      value: `${apy(f.borrowUsed)} (${f.borrowBasis}${f.breakEven === null ? '' : `, break-even ${apy(f.breakEven)}`})`,
      inline: `Borrow ${apy(f.borrowUsed)} (${f.borrowBasis}${f.breakEven === null ? '' : `, break-even ${apy(f.breakEven)}`})`,
      hide: '@min-[780px]:hidden',
    },
    {
      label: 'Liquidation buffer',
      value: f.buffer === null ? '—' : pct(f.buffer, 1),
      inline: `Buffer ${f.buffer === null ? '—' : pct(f.buffer, 1)}`,
      hide: '@min-[860px]:hidden',
    },
    {
      label: 'LTV',
      value: `${pct(r.maxLtv, 1)}${r.liquidationLtv !== r.maxLtv ? `, liq. ${pct(r.liquidationLtv, 1)}` : ''}`,
      inline: `LTV ${pct(r.maxLtv, 1)}${r.liquidationLtv !== r.maxLtv ? `, liq. ${pct(r.liquidationLtv, 1)}` : ''}`,
      hide: '@min-[940px]:hidden',
    },
    {
      label: 'Worst drawdown',
      value: `${drawdownText(r)}${r.drawdown && r.drawdown.depth >= 0.0005 ? ` (${historyText(r)})` : r.drawdown ? ' (NAV-based)' : ''}`,
      inline: `Drawdown ${drawdownText(r)}${r.drawdown && r.drawdown.depth >= 0.0005 ? ` (${historyText(r)})` : ''}`,
      hide: '@min-[1120px]:hidden',
    },
    {
      label: 'Collateral APY',
      value: `${f.collateralApyUsed === null ? '—' : apy(f.collateralApyUsed)}${basis === '7d' || basis === '30d' ? ` (${basis === '7d' ? '7-day' : '30-day'})` : ''}`,
      inline: `Collateral APY ${f.collateralApyUsed === null ? '—' : apy(f.collateralApyUsed)}${basis === '7d' || basis === '30d' ? ` (${basis === '7d' ? '7-day' : '30-day'})` : ''}`,
      hide: '@min-[1220px]:hidden',
    },
    {
      label: 'Available to borrow',
      value: availableValue,
      inline: <>Available {availableValue}</>,
      hide: '@min-[1350px]:hidden',
    },
    {
      label: 'Max investment',
      value: f.maxInvest === null ? '—' : usd(f.maxInvest),
      inline: `Max investment ${f.maxInvest === null ? '—' : usd(f.maxInvest)}`,
      hide: '@min-[1420px]:hidden',
    },
  ];
  return (
    <tr
      className={`group relative border-b border-rule last:border-0 hover:bg-wash ${muted ? 'text-muted opacity-70' : ''}`}
    >
      <td className="py-3.5 pr-3 pl-4 align-top sm:pl-5 lg:pl-7">
        <div className="flex min-w-0 items-start gap-3">
          <PairMark
            collateralSymbol={r.collateral.symbol}
            logo={r.collateral.logo}
            loanSymbol={r.loan.symbol}
            loanLogo={r.loan.logo}
          />
          <div className="min-w-0">
            <Link
              href={r.href}
              className="block font-medium wrap-anywhere text-ink after:absolute after:inset-0 after:content-['']"
            >
              {r.collateral.symbol} / {r.loan.symbol}
            </Link>
            <Link
              href={`/vaults/${r.collateral.productSlug}`}
              title={`${r.collateral.productName}: product page`}
              className="relative z-10 block w-fit max-w-full text-[13px] wrap-anywhere text-muted underline decoration-s3 underline-offset-2 hover:text-ink hover:decoration-ink"
            >
              {r.collateral.productName}
            </Link>
            {r.reason ? <span className="block text-[13px] text-stale">{r.reason}</span> : null}
            {fit ? (
              <span
                className={`block text-[13px] tabular-nums ${fit.fits ? 'text-muted' : 'text-stale'}`}
              >
                {f.leverage <= 1
                  ? `${usd(fit.amount)} at 1× needs no borrow`
                  : fit.fits
                    ? `${usd(fit.amount)} at ${fmtX(f.leverage)}: borrows ${usd(fit.borrow)} of ${usd(r.availableUsd)} available`
                    : `Does not fit: ${usd(fit.amount)} at ${fmtX(f.leverage)} needs ${usd(fit.borrow)} borrowed, ${usd(r.availableUsd)} available`}
              </span>
            ) : null}
            {r.eMode ? (
              <span className="block text-[13px] text-muted">E-mode: {r.eMode}</span>
            ) : null}
            <span className="flex flex-wrap gap-x-3 text-[13px] text-muted tabular-nums">
              <span className="inline-flex items-center gap-1.5 @min-[1020px]:hidden">
                <PlatformMark platform={r.protocol} />
                {r.protocolLabel} · {CHAIN_SHORT[r.chainId] ?? String(r.chainId)}
              </span>
            </span>
            {/* From 700px the column cells carry most facts; what is left folds in here. */}
            <span className="hidden flex-wrap gap-x-3 text-[13px] text-muted tabular-nums @min-[700px]:flex">
              {facts.map((x) => (
                <span key={x.label} className={x.hide}>
                  {x.inline}
                </span>
              ))}
            </span>
            {/* Below 700px the facts and the leverage stepper sit behind one toggle. */}
            <details className="relative z-10 @min-[700px]:hidden">
              <summary className="-ml-2 inline-flex min-h-11 cursor-pointer items-center px-2 text-[13px] text-muted hover:text-ink">
                Details and leverage
              </summary>
              <div className="pb-2">
                <LeverageStepper r={r} f={f} own={own} onChange={onLeverage} />
                <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px] text-muted">
                  {facts.map((x) => (
                    <Fragment key={x.label}>
                      <dt>{x.label}</dt>
                      <dd className="font-mono tabular-nums">{x.value}</dd>
                    </Fragment>
                  ))}
                </dl>
              </div>
            </details>
          </div>
        </div>
      </td>
      <td className="hidden px-3 py-3.5 align-top @min-[1320px]:px-2 @min-[1500px]:table-cell">
        <span className="block truncate text-ink" title={r.collateral.category}>
          {r.collateral.category}
        </span>
        {r.exit ? (
          <span className="mt-0.5 block truncate text-[12px] text-muted" title={r.exit}>
            {r.exit}
          </span>
        ) : null}
      </td>
      <td className="hidden px-3 py-3.5 align-top @min-[1020px]:table-cell @min-[1320px]:px-2">
        <span className="flex items-center gap-1.5 whitespace-nowrap text-ink">
          <PlatformMark platform={r.protocol} />
          {r.protocolLabel}
        </span>
        <span className="mt-1 block">
          <ChainTag label={CHAIN_SHORT[r.chainId] ?? String(r.chainId)} chainId={r.chainId} />
        </span>
      </td>
      <td
        className={`${num} font-medium ${f.net !== null && f.net < 0 ? 'text-down' : 'text-ink'}`}
        title={
          f.net === null
            ? 'No collateral APY for this basis, so no net APY.'
            : `${f.leverage.toFixed(2)} × ${pct(f.collateralApyUsed)} − ${(f.leverage - 1).toFixed(2)} × ${pct(f.borrowUsed)} (${f.borrowBasis === 'average' ? `${avgLabel} borrow rate` : f.borrowBasis === 'spot' ? 'spot borrow rate' : 'spot borrow rate, no history'}). Ignores swap costs and rate changes.`
        }
      >
        {apy(f.net)}
        <span className="block text-[12px] font-normal text-faint @min-[700px]:hidden">
          at {fmtX(f.leverage)}
        </span>
      </td>
      <td className={`${num} hidden @min-[700px]:table-cell`}>
        <LeverageStepper r={r} f={f} own={own} onChange={onLeverage} />
      </td>
      <td
        className={`${num} hidden @min-[1220px]:table-cell`}
        title={`Collateral APY: ${capWindow}. Excludes incentives.`}
      >
        {f.collateralApyUsed === null ? dash : apy(f.collateralApyUsed)}
        {basis === '7d' || basis === '30d' ? (
          <span className={cellSub}>{basis === '7d' ? '7-day' : '30-day'}</span>
        ) : null}
      </td>
      <td className={`${num} hidden @min-[780px]:table-cell`} title={borrowTitle}>
        {apy(f.borrowUsed)}
        <span className={`${cellSub} whitespace-nowrap`}>
          {avg ? (
            <>
              spot {apy(r.borrowApy)}
              <span className="block">
                {avgLabel} {apy(avg.rate)}
              </span>
            </>
          ) : (
            'spot only'
          )}
        </span>
        <span className={`${cellSub} whitespace-nowrap`}>
          {f.breakEven === null ? (
            'no break-even at 1×'
          ) : (
            <>
              <MetricLabel id="break-even-borrow" align="end" className="z-10">
                break-even
              </MetricLabel>{' '}
              <span title={breakEvenTitle}>{apy(f.breakEven)}</span>
            </>
          )}
        </span>
      </td>
      <td
        className={`${num} hidden @min-[940px]:table-cell`}
        title={
          r.protocol === 'morpho'
            ? 'Morpho has one limit: the LLTV. It is both the most you can borrow and the level at which liquidation starts.'
            : r.protocol === 'euler'
              ? 'Borrow LTV is the most you can borrow; the liquidation LTV is where liquidation starts. As the Euler vault’s governor set them for this collateral.'
              : r.protocol === 'curvance'
                ? 'Max LTV is the most you can borrow against the collateral token; liquidation starts at the higher level. As the Curvance market manager stores them for this collateral.'
                : r.protocol === 'compound'
                  ? 'Borrow collateral factor is the most you can borrow; past the liquidation collateral factor the position can be absorbed. As the Comet stores them for this collateral.'
                  : r.eMode
                    ? `${r.protocolLabel} e-mode category “${r.eMode}”: its LTV is the most you can borrow, its liquidation threshold is where liquidation starts. Only collateral and debt the category lists qualify.`
                    : `Max LTV is the most you can borrow; the liquidation threshold is where liquidation starts. ${r.protocolLabel} reserve parameters.`
        }
      >
        {pct(r.maxLtv, 1)}
        {r.liquidationLtv !== r.maxLtv ? (
          <span className={`${cellSub} whitespace-nowrap`}>liq. {pct(r.liquidationLtv, 1)}</span>
        ) : null}
      </td>
      <td
        className={`${num} hidden @min-[860px]:table-cell`}
        title="How far the collateral price can fall before liquidation: 1 − LTV used ÷ liquidation LTV."
      >
        {f.buffer === null ? dash : pct(f.buffer, 1)}
      </td>
      <td
        className={`${num} hidden @min-[1120px]:table-cell`}
        title={
          r.drawdown
            ? `${historyText(r)}: the largest fall in the product's stored NAV or share price, not its market price.${r.drawdown.depth >= 0.0005 ? ` Peak ${date(r.drawdown.peakAt)}, trough ${date(r.drawdown.troughAt)}.` : ''}${r.drawdown.depth > 0.5 ? ' A fall this large usually comes from a bad feed answer or a restated price: check the product page.' : ''}`
            : 'Fewer than two price points stored for this product.'
        }
      >
        {r.drawdown ? (
          <>
            {drawdownText(r)}
            {r.drawdown.depth >= 0.0005 ? (
              <span className={`${cellSub} whitespace-nowrap`}>
                {date(r.drawdown.peakAt)} →
                <span className="block">{date(r.drawdown.troughAt)}</span>
              </span>
            ) : (
              <span className={cellSub}>NAV-based</span>
            )}
            {r.drawdown.depth >= 0.0005 ? <span className={cellSub}>{historyText(r)}</span> : null}
          </>
        ) : (
          dash
        )}
      </td>
      <td
        className={`${num} hidden @min-[1350px]:table-cell`}
        title={`Supplied minus borrowed, in USD. Market state as of ${utc(r.asOf)}${r.usdAsOf && r.usdAsOf !== r.asOf ? `, USD price of ${r.loan.symbol} as of ${utc(r.usdAsOf)}` : ''}. Source: ${r.source}.`}
      >
        <span className="flex items-center justify-end gap-2.5">
          {r.utilization !== null ? <UtilizationRing value={r.utilization} /> : null}
          {/* Fixed width so the rings line up down the column. */}
          <span className="w-[150px] text-left">
            <span className="block whitespace-nowrap">
              {usd(r.availableUsd)}
              {r.totalSuppliedUsd === null ? null : (
                <span className="text-faint"> of {usd(r.totalSuppliedUsd)}</span>
              )}
            </span>
            {util ? (
              <span
                className={`${cellSub} whitespace-nowrap ${(r.utilization ?? 0) >= HIGH_UTILIZATION ? 'text-stale' : ''}`}
              >
                {util} utilized
              </span>
            ) : null}
          </span>
        </span>
      </td>
      <td
        className={`${num} hidden @min-[1420px]:table-cell`}
        title={`The most of your own money this market can take at ${fmtX(f.leverage)}: past it, the borrow, (L − 1) × your money, would exceed what is available to borrow.`}
      >
        {f.maxInvest === null ? dash : usd(f.maxInvest)}
      </td>
    </tr>
  );
}
