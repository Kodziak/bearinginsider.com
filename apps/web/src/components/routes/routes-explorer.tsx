'use client';

import { ChevronDown } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { RouteTable } from '@/components/routes/route-table';
import { Avatar, Card, CardHeader } from '@/components/ui';
import { asOfLabel } from '@/lib/as-of';
import {
  FAMILY_LABEL,
  LOOP_LEVERAGE,
  parseRouteQuery,
  quickAssets,
  ROUTE_KIND_ORDER,
  routeHref,
  routesFor,
  type AssetOption,
  type Family,
  type Route,
  type RouteKind,
  type RouteQuery,
  type RouteSort,
} from '@/lib/asset-routes';
import { chainLabel, initials, num, usd } from '@/lib/format';

/** Rows before "Show all". */
const SHOWN = 20;
/** Tokens offered before "All tokens". */
const QUICK = 7;

const KIND_NOTE: Record<RouteKind, string> = {
  vault:
    'Vaults: products whose deposit asset our data states as this token. APY is the 30-day figure from the product’s own share price or NAV where we compute one, else the provider’s, with its method on the badge.',
  supply:
    'Lending: markets, reserves and lending vaults that take this token. Rates are the supply rate now (spot), not a trailing average. Reserves that take the token as collateral only pay no rate and come last in the APY order. Markets under the size floor are left out.',
  loop: `Loops: leveraged-yield pairings that borrow this token against a tracked product that takes the same token as its deposit. APY is net on your own money at ${LOOP_LEVERAGE}×, or the most the market allows if lower; other leverage is on the market page. Room is what can be borrowed now.`,
};
const KIND_TAB: Record<RouteKind, string> = { vault: 'Vaults', supply: 'Lending', loop: 'Loops' };

const FIELD =
  'h-11 w-full rounded-full border border-rule bg-surface px-4 text-[16px] text-ink md:text-[14px]';

/**
 * The picker, the amount and the one list of routes, switched by kind and ordered by APY or size. Every route is on the page already, so choosing a
 * token, a chain or an amount answers at once; the URL follows through the History API, which keeps
 * it shareable and makes Back work without a request.
 */
/** A price or a small amount keeps its cents ("$1.08"); from $1,000 whole dollars are enough. */
const unitUsd = (v: number) =>
  Math.abs(v) >= 1000
    ? usd(v, { compact: false })
    : `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: v < 0.1 ? 4 : 2 })}`;

export function RoutesExplorer({
  groups,
  routes,
  logos,
  prices,
  now,
}: {
  groups: { family: Family; assets: AssetOption[] }[];
  routes: Route[];
  logos: Record<string, string>;
  prices: Record<string, { usd: number; at: string | null; source: string }>;
  now: number;
}) {
  const sp = useSearchParams();
  const known = new Set(groups.flatMap((g) => g.assets.map((a) => a.symbol)));
  const q = parseRouteQuery(Object.fromEntries(sp), known);
  // Without a token in the URL the page opens on the one with the most routes.
  const asset = q.asset ?? quickAssets(groups, 1)[0]?.symbol ?? null;
  const mine = routes.filter((r) => r.asset === asset);
  const chains = [...new Set(mine.map((r) => r.chainId))].toSorted((a, b) => a - b);
  const chain = q.chain !== null && chains.includes(q.chain) ? q.chain : null;
  const { kind, sort } = q;
  const option = groups.flatMap((g) => g.assets).find((a) => a.symbol === asset);

  const [open, setOpen] = useState(false);
  const card = useRef<HTMLDivElement>(null);

  // The field holds what is typed; the URL follows it, and Back or a new token resets it.
  const urlAmount = q.amount === null ? '' : String(q.amount);
  const [typed, setTyped] = useState(urlAmount);
  const [seen, setSeen] = useState(urlAmount);
  if (seen !== urlAmount) {
    setSeen(urlAmount);
    if ((parseAmount(typed) ?? '') !== (q.amount ?? '')) setTyped(urlAmount);
  }
  const amount = parseAmount(typed);
  useEffect(() => {
    if (amount === q.amount) return;
    const t = setTimeout(() => {
      history.replaceState(null, '', routeHref({ asset, chain, amount, kind, sort }));
    }, 300);
    return () => clearTimeout(t);
  }, [amount, q.amount, asset, chain, kind, sort]);

  if (!asset || !option) return null;

  const choose = (a: AssetOption) => {
    // An amount of one unit says nothing about another: 10,000 USDC is not 10,000 WETH.
    const keep = a.family === option.family ? amount : null;
    if (keep === null) setTyped('');
    history.pushState(null, '', routeHref({ asset: a.symbol, amount: keep, kind, sort }));
    if (open) {
      setOpen(false);
      // The long list folds away: bring the chosen token's figures back on screen.
      requestAnimationFrame(() => {
        const el = card.current;
        if (el && el.getBoundingClientRect().top < 64) el.scrollIntoView({ block: 'start' });
      });
    }
  };

  const price = prices[asset] ?? null;
  const amountUsd = amount !== null && price ? amount * price.usd : null;
  const list = routesFor(routes, { asset, chain, kind, sort });
  const total = list.counts.vault + list.counts.supply + list.counts.loop;
  // One history entry per token: the switch, the order and the filters replace it.
  const set = (next: Partial<RouteQuery>) =>
    history.replaceState(null, '', routeHref({ asset, amount, chain, kind, sort, ...next }));

  const chip = (a: AssetOption) => (
    <Link
      key={a.symbol}
      href={routeHref({ asset: a.symbol })}
      prefetch={false}
      onNavigate={(e) => {
        e.preventDefault();
        choose(a);
      }}
      aria-current={a.symbol === asset ? 'true' : undefined}
      className={`inline-flex min-h-11 items-center gap-2 rounded-full border py-1 pr-4 pl-3 text-[14px] transition-[background-color,border-color,color,scale] duration-150 active:scale-[0.96] ${
        a.symbol === asset
          ? 'border-ink bg-ink text-surface'
          : 'border-rule text-ink hover:border-s3'
      }`}
    >
      <Avatar text={initials(a.symbol)} src={logos[a.symbol]} tone="soft" size={20} />
      {a.symbol}
      <span
        className={`tabular-nums ${a.symbol === asset ? 'text-surface/70' : 'text-muted'}`}
        title={`${a.routes} ${a.routes === 1 ? 'route' : 'routes'}`}
      >
        {a.routes}
      </span>
    </Link>
  );

  return (
    <>
      <div ref={card} className="scroll-mt-20">
        <Card>
          <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
            <CardHeader
              title="Asset you hold"
              subtitle="With the number of routes for each. USDC and USDT are separate lists: no two tokens are treated as one"
            />
          </div>
          <div className="px-4 pb-5 sm:px-5 lg:px-7 lg:pb-6">
            {open ? (
              <div id="all-tokens" className="flex flex-col gap-4">
                {groups.map((g) => (
                  <div key={g.family}>
                    <div className="mb-2 text-[13px] text-muted">{FAMILY_LABEL[g.family]}</div>
                    <div className="flex flex-wrap gap-2">{g.assets.map(chip)}</div>
                  </div>
                ))}
                <div>
                  <TokensToggle open onClick={() => setOpen(false)} count={known.size} />
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {quickAssets(groups, QUICK, asset).map(chip)}
                {known.size > QUICK ? (
                  <TokensToggle open={false} onClick={() => setOpen(true)} count={known.size} />
                ) : null}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-5 border-t border-rule px-4 py-5 sm:px-5 lg:flex-row lg:items-center lg:justify-between lg:gap-8 lg:px-7">
            <div className="flex min-w-0 items-center gap-3">
              <Avatar text={initials(asset)} src={logos[asset]} tone="soft" size={28} />
              <div className="min-w-0">
                <h2 className="text-[22px] leading-tight font-medium tracking-[-0.02em] text-ink">
                  {asset}
                </h2>
                <p className="text-[14px] text-muted tabular-nums" role="status">
                  {total} {total === 1 ? 'route' : 'routes'}
                  {chain === null ? '' : ` on ${chainLabel(chain)}`}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:w-[480px] lg:shrink-0">
              <label className="flex flex-col gap-1 text-[13px] text-muted">
                Amount of {asset} (optional)
                <input
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="10000"
                  className={FIELD}
                />
              </label>
              <label className="flex flex-col gap-1 text-[13px] text-muted">
                Chain
                <select
                  value={chain ?? ''}
                  onChange={(e) => set({ chain: Number(e.target.value) || null })}
                  className={FIELD}
                >
                  <option value="">All chains</option>
                  {chains.map((c) => (
                    <option key={c} value={c}>
                      {chainLabel(c)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
          <p className="px-4 pb-5 text-[13px] text-muted tabular-nums sm:px-5 lg:px-7">
            {price
              ? `${num(amount ?? 1, 2)} ${asset} ≈ ${unitUsd(amountUsd ?? price.usd)} (${price.source}, as of ${asOfLabel(price.at) || 'date not stated'}). ${amount === null ? 'Enter an amount to see it against each route’s size and room.' : 'Each row sets it against the route’s size and the room it states.'}`
              : `We hold no USD price for ${asset}, so an amount is not set against sizes.`}
          </p>
        </Card>
      </div>

      <RouteList
        key={`${asset}:${kind}:${chain}`}
        counts={list.counts}
        total={total}
        routes={list.routes}
        kind={kind}
        sort={sort}
        onKind={(k) => set({ kind: k })}
        onSort={(v) => set({ sort: v })}
        asset={asset}
        chain={chain}
        amountUsd={amountUsd}
        now={now}
      />
    </>
  );
}

/** "10,000.5" to 10000.5; null for anything that is not a positive amount. */
const parseAmount = (text: string): number | null =>
  parseRouteQuery({ amount: text }, new Set()).amount;

function TokensToggle({
  open,
  onClick,
  count,
}: {
  open: boolean;
  onClick: () => void;
  count: number;
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onClick}
      className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[14px] text-muted transition-[color,scale] duration-150 hover:text-ink active:scale-[0.96]"
    >
      {open ? 'Show fewer' : `All ${count} tokens`}
      <ChevronDown size={16} className={open ? 'rotate-180' : ''} aria-hidden />
    </button>
  );
}

/** A segmented switch: every option stays visible, so nothing is hidden behind a menu. */
function Switch<T extends string | null>({
  label,
  value,
  options,
  onChange,
  fill = false,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; count?: number }[];
  onChange: (v: T) => void;
  /** Takes the full width on phones, so four options fit without wrapping. */
  fill?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={`flex rounded-full bg-tile p-1 ${fill ? 'w-full sm:w-auto' : ''}`}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.value)}
            className={`flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full border px-2.5 text-[13px] whitespace-nowrap transition-[color,background-color,border-color,scale] duration-150 active:scale-[0.96] sm:px-3 md:h-8 ${
              fill ? 'flex-1 sm:flex-none' : ''
            } ${on ? 'border-rule bg-surface text-ink' : 'border-transparent text-muted hover:text-ink'}`}
          >
            {o.label}
            {o.count === undefined ? null : (
              <span className="text-muted tabular-nums">{o.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function RouteList({
  counts,
  total,
  routes,
  kind,
  sort,
  onKind,
  onSort,
  asset,
  chain,
  amountUsd,
  now,
}: {
  counts: Record<RouteKind, number>;
  total: number;
  routes: Route[];
  kind: RouteKind | null;
  sort: RouteSort;
  onKind: (k: RouteKind | null) => void;
  onSort: (s: RouteSort) => void;
  asset: string;
  chain: RouteQuery['chain'];
  amountUsd: number | null;
  now: number;
}) {
  const [all, setAll] = useState(false);
  const kinds = kind ? [kind] : ROUTE_KIND_ORDER.filter((k) => counts[k] > 0);
  return (
    <Card>
      <div className="flex flex-col gap-3 px-4 py-4 sm:px-5 md:flex-row md:items-center md:justify-between lg:px-7">
        <Switch
          label="Kind of route"
          fill
          value={kind}
          onChange={onKind}
          options={[
            { value: null, label: 'All', count: total },
            ...ROUTE_KIND_ORDER.map((k) => ({ value: k, label: KIND_TAB[k], count: counts[k] })),
          ]}
        />
        <div className="flex items-center gap-2">
          <span className="text-[13px] whitespace-nowrap text-muted">Order by</span>
          <Switch
            label="Order"
            value={sort}
            onChange={onSort}
            options={[
              { value: 'apy', label: 'Highest APY' },
              { value: 'size', label: 'Largest size' },
            ]}
          />
        </div>
      </div>
      {routes.length ? (
        <div className="@container">
          <RouteTable
            routes={all ? routes : routes.slice(0, SHOWN)}
            amountUsd={amountUsd}
            now={now}
          />
          {!all && routes.length > SHOWN ? (
            <button
              type="button"
              onClick={() => setAll(true)}
              className="flex min-h-11 w-full cursor-pointer items-center border-t border-rule px-4 text-left text-[14px] text-accent hover:underline sm:px-5 lg:px-7"
            >
              Show all {routes.length} (the {SHOWN} {sort === 'size' ? 'largest' : 'highest'} are
              shown)
            </button>
          ) : null}
        </div>
      ) : (
        <p className="border-t border-rule px-4 py-6 text-[14px] text-muted sm:px-5 lg:px-7">
          None in our data for {asset}
          {chain !== null ? ` on ${chainLabel(chain)}` : ''}.
        </p>
      )}
      <div className="flex flex-col gap-1.5 border-t border-rule px-4 py-4 text-[13px] text-muted sm:px-5 lg:px-7">
        {kinds.length > 1 && sort === 'apy' ? (
          <p>
            The list mixes methods: 30-day, spot and net-of-borrow figures. The badge on each row
            says which one it is.
          </p>
        ) : null}
        {kinds.map((k) => (
          <p key={k}>{KIND_NOTE[k]}</p>
        ))}
      </div>
    </Card>
  );
}
