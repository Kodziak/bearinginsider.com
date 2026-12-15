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
  parseRouteQuery,
  quickAssets,
  ROUTE_KIND_TITLE,
  routeHref,
  routesFor,
  type AssetOption,
  type Family,
  type Route,
  type RouteKind,
  type RouteQuery,
} from '@/lib/asset-routes';
import { chainLabel, initials, num, usd } from '@/lib/format';

/** Rows per group before "Show all". */
const SHOWN = 15;
/** Tokens offered before "All tokens". */
const QUICK = 7;

const KIND_NOTE: Record<RouteKind, string> = {
  vault:
    'Products whose deposit asset our data states as this token. APY is the 30-day figure from the product’s own share price or NAV where we compute one, else the provider’s with its method on the badge.',
  supply:
    'Lending markets, reserves and lending vaults that take this token. Rates are the supply rate now (spot), not a trailing average. Markets under the size floor are left out.',
  loop: 'Leveraged-yield pairings that borrow this token against a tracked product that itself takes this token as its deposit. Collateral APY is the product’s; the borrow rate is spot. Room is what can be borrowed now. A loop’s net result depends on the leverage chosen: see the market page.',
};
const KIND_COUNT: Record<RouteKind, [one: string, many: string]> = {
  vault: ['vault', 'vaults'],
  supply: ['lending market', 'lending markets'],
  loop: ['loop', 'loops'],
};

const FIELD =
  'h-11 w-full rounded-full border border-rule bg-surface px-4 text-[16px] text-ink md:text-[14px]';

/**
 * The picker, the amount and the route tables. Every route is on the page already, so choosing a
 * token, a chain or an amount answers at once; the URL follows through the History API, which keeps
 * it shareable and makes Back work without a request.
 */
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
      history.replaceState(null, '', routeHref({ asset, chain, amount }));
    }, 300);
    return () => clearTimeout(t);
  }, [amount, q.amount, asset, chain]);

  if (!asset || !option) return null;

  const choose = (a: AssetOption) => {
    // An amount of one unit says nothing about another: 10,000 USDC is not 10,000 WETH.
    const keep = a.family === option.family ? amount : null;
    if (keep === null) setTyped('');
    history.pushState(null, '', routeHref({ asset: a.symbol, amount: keep }));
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
  const results = routesFor(routes, { asset, chain, amount });
  const total = results.reduce((n, g) => n + g.routes.length, 0);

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
      className={`inline-flex min-h-11 items-center gap-2 rounded-full border py-1 pr-4 pl-2 text-[14px] transition-[background-color,border-color,color,scale] duration-150 active:scale-[0.96] ${
        a.symbol === asset
          ? 'border-ink bg-ink text-surface'
          : 'border-rule text-ink hover:border-s3'
      }`}
    >
      <Avatar text={initials(a.symbol)} src={logos[a.symbol]} tone="soft" size={28} />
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
            <div className="flex min-w-0 items-center gap-4">
              <Avatar text={initials(asset)} src={logos[asset]} tone="soft" size={48} />
              <div className="min-w-0">
                <h2 className="text-[22px] leading-tight font-medium tracking-[-0.02em] text-ink">
                  {asset}
                </h2>
                <p className="mt-1 flex flex-wrap gap-x-3 text-[14px] text-muted" role="status">
                  {results.map((g) => (
                    <a
                      key={g.kind}
                      href={`#${g.kind}`}
                      className="underline decoration-s3 underline-offset-2 hover:text-ink max-sm:py-1"
                    >
                      {g.routes.length} {KIND_COUNT[g.kind][g.routes.length === 1 ? 0 : 1]}
                    </a>
                  ))}
                  <span className="sr-only">{total} routes in total</span>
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
                  onChange={(e) =>
                    history.replaceState(
                      null,
                      '',
                      routeHref({ asset, amount, chain: Number(e.target.value) || null }),
                    )
                  }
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
              ? `${num(amount ?? 1, 2)} ${asset} ≈ ${usd(amountUsd ?? price.usd, { compact: false })} (${price.source}, as of ${asOfLabel(price.at) || 'date not stated'}). ${amount === null ? 'Enter an amount to see it against each route’s size and room.' : 'Each row sets it against the route’s size and the room it states.'}`
              : `We hold no USD price for ${asset}, so an amount is not set against sizes.`}
          </p>
        </Card>
      </div>

      {results.map((g) => (
        <RouteGroup
          key={`${g.kind}:${asset}`}
          kind={g.kind}
          routes={g.routes}
          asset={asset}
          chain={chain}
          amountUsd={amountUsd}
          now={now}
        />
      ))}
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

function RouteGroup({
  kind,
  routes,
  asset,
  chain,
  amountUsd,
  now,
}: {
  kind: RouteKind;
  routes: Route[];
  asset: string;
  chain: RouteQuery['chain'];
  amountUsd: number | null;
  now: number;
}) {
  const [all, setAll] = useState(false);
  return (
    <div id={kind} className="scroll-mt-20">
      <Card>
        <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
          <CardHeader
            title={`${ROUTE_KIND_TITLE[kind]} (${routes.length})`}
            subtitle={`${KIND_NOTE[kind]} Ordered by size (TVL, or market supply), largest first.`}
          />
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
                Show all {routes.length} (the {SHOWN} largest are shown)
              </button>
            ) : null}
          </div>
        ) : (
          <p className="border-t border-rule px-4 py-6 text-[14px] text-muted sm:px-5 lg:px-7">
            None in our data for {asset}
            {chain !== null ? ` on ${chainLabel(chain)}` : ''}.
          </p>
        )}
      </Card>
    </div>
  );
}
