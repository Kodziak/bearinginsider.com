import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { PageHeader, BUTTON_PRIMARY } from '@/components/page-header';
import { RouteTable } from '@/components/routes/route-table';
import { Card, CardHeader } from '@/components/ui';
import {
  assetOptions,
  FAMILY_LABEL,
  parseRouteQuery,
  ROUTE_KIND_TITLE,
  routeHref,
  routesFor,
  type RouteKind,
} from '@/lib/asset-routes';
import { asOfLabel } from '@/lib/as-of';
import { chainLabel, num, usd } from '@/lib/format';
import { familyOf, getRoutes } from '@/lib/routes';
import { pageMetadata } from '@/lib/seo';

export const metadata: Metadata = pageMetadata({
  path: '/routes',
  title: 'Routes by asset: where USDC, ETH or BTC can go',
  description:
    'Pick a token you hold and see the tracked vaults that take it, the lending markets to supply it to and the loops that borrow it, with 30-day APY or labelled rate, exit terms, size, source and as-of.',
});

/** Rows per group before "Show all". */
const SHOWN = 15;

const KIND_NOTE: Record<RouteKind, string> = {
  vault:
    'Products whose deposit asset our data states as this token. APY is the 30-day figure from the product’s own share price or NAV where we compute one, else the provider’s with its method on the badge.',
  supply:
    'Morpho markets that lend this token, Tydro reserves and Euler lending vaults. Rates are the supply rate now (spot), not a trailing average. Markets under the size floor are left out.',
  loop: 'Leveraged-yield pairings that borrow this token against a tracked product that itself takes this token as its deposit. Collateral APY is the product’s; the borrow rate is spot. Room is what can be borrowed now. A loop’s net result depends on the leverage chosen: see the market page.',
};

export default function RoutesPage({ searchParams }: PageProps<'/routes'>) {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <PageHeader
        title="Routes by asset"
        exports={false}
        subtitle="Pick a token you hold: the tracked vaults, lending markets and loops that take it"
      />
      <Suspense fallback={<Card className="h-64" />}>
        <Content searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const chip = (active: boolean) =>
  `inline-flex min-h-11 items-center gap-1.5 rounded-full border px-4 text-[14px] sm:min-h-8 sm:text-[13px] ${
    active ? 'border-ink bg-ink text-surface' : 'border-rule text-ink hover:border-s3'
  }`;

async function Content({ searchParams }: { searchParams: PageProps<'/routes'>['searchParams'] }) {
  const [d, sp] = await Promise.all([getRoutes(), searchParams]);
  const options = assetOptions(d.routes, familyOf);
  const known = new Set(options.flatMap((g) => g.assets.map((a) => a.symbol)));
  const q = parseRouteQuery(sp, known);
  const mine = q.asset ? d.routes.filter((r) => r.asset === q.asset) : [];
  const chains = [...new Set(mine.map((r) => r.chainId))].toSorted((a, b) => a - b);
  const chain = q.chain !== null && chains.includes(q.chain) ? q.chain : null;
  const groups = routesFor(d.routes, { ...q, chain });
  const showAll = (Array.isArray(sp.all) ? sp.all[0] : sp.all) === '1';
  const allHref = `${routeHref({ ...q, chain })}${q.asset ? '&' : '?'}all=1`;
  const price = q.asset ? (d.prices[q.asset] ?? null) : null;
  const amountUsd = q.amount !== null && price ? q.amount * price.usd : null;
  const hiddenParts = [
    d.hidden.closed ? `${d.hidden.closed} closed, paused or frozen` : null,
    d.hidden.floor ? `${d.hidden.floor} vaults under ${usd(100_000)} TVL` : null,
    d.hidden.smallMarkets ? `${d.hidden.smallMarkets} small or unpriced markets` : null,
  ].filter(Boolean);

  return (
    <>
      <Card>
        <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
          <CardHeader
            title="Asset"
            subtitle="Tokens that have at least one route in our data, grouped by unit, the largest total size first. Each token is its own route list: USDC and USDT are not merged."
          />
        </div>
        <div className="flex flex-col gap-4 px-4 pb-5 sm:px-5 lg:px-7 lg:pb-6">
          {options.map((g) => (
            <div key={g.family}>
              <div className="mb-2 text-[13px] text-muted">{FAMILY_LABEL[g.family]}</div>
              <div className="flex flex-wrap gap-2">
                {g.assets.map((a) => (
                  <Link
                    key={a.symbol}
                    href={routeHref({ asset: a.symbol, amount: q.amount })}
                    className={chip(q.asset === a.symbol)}
                    aria-current={q.asset === a.symbol ? 'true' : undefined}
                  >
                    {a.symbol}
                    <span className={q.asset === a.symbol ? 'text-surface/70' : 'text-muted'}>
                      {a.routes}
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </div>
        {q.asset ? (
          <form
            action="/routes"
            method="get"
            className="flex flex-col gap-3 border-t border-rule px-4 py-4 sm:flex-row sm:flex-wrap sm:items-end sm:px-5 lg:px-7"
          >
            <input type="hidden" name="asset" value={q.asset} />
            <label className="flex flex-col gap-1 text-[13px] text-muted">
              Amount of {q.asset} (optional)
              <input
                name="amount"
                inputMode="decimal"
                defaultValue={q.amount ?? ''}
                placeholder="10000"
                className="h-11 w-full rounded-full border border-rule bg-surface px-4 text-[16px] text-ink sm:w-48 md:text-[14px]"
              />
            </label>
            <label className="flex flex-col gap-1 text-[13px] text-muted">
              Chain
              <select
                name="chain"
                defaultValue={chain ?? ''}
                className="h-11 w-full rounded-full border border-rule bg-surface px-4 text-[16px] text-ink sm:w-56 md:text-[14px]"
              >
                <option value="">All chains</option>
                {chains.map((c) => (
                  <option key={c} value={c}>
                    {chainLabel(c)}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className={BUTTON_PRIMARY}>
              Show routes
            </button>
            {q.amount !== null ? (
              <p className="text-[13px] text-muted sm:basis-full">
                {price
                  ? `${num(q.amount, 2)} ${q.asset} ≈ ${usd(amountUsd, { compact: false })} at ${usd(price.usd, { compact: false })} per ${q.asset} (${price.source}, as of ${asOfLabel(price.at) || 'date not stated'}). Each row sets this against its size and the room it states.`
                  : `We hold no USD price for ${q.asset}, so the amount is not set against sizes.`}
              </p>
            ) : null}
          </form>
        ) : null}
      </Card>

      {!q.asset ? (
        <p className="text-[14px] text-muted">
          Choose a token above. The page lists facts from our data for each route: no ranking by
          yield and no suggestion of where to put it.
        </p>
      ) : (
        groups.map((g) => (
          <Card key={g.kind}>
            <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
              <CardHeader
                title={`${ROUTE_KIND_TITLE[g.kind]} (${g.routes.length})`}
                subtitle={`${KIND_NOTE[g.kind]} Ordered by size (TVL, or market supply), largest first.`}
              />
            </div>
            {g.routes.length ? (
              <div className="@container">
                <RouteTable
                  routes={showAll ? g.routes : g.routes.slice(0, SHOWN)}
                  amountUsd={amountUsd}
                  now={d.now}
                />
                {!showAll && g.routes.length > SHOWN ? (
                  <Link
                    href={allHref}
                    className="flex min-h-11 items-center border-t border-rule px-4 text-[14px] text-accent hover:underline sm:px-5 lg:px-7"
                  >
                    Show all {g.routes.length} (the {SHOWN} largest are shown)
                  </Link>
                ) : null}
              </div>
            ) : (
              <p className="border-t border-rule px-4 py-6 text-[14px] text-muted sm:px-5 lg:px-7">
                None in our data for {q.asset}
                {chain !== null ? ` on ${chainLabel(chain)}` : ''}.
              </p>
            )}
          </Card>
        ))
      )}

      <p className="text-[13px] text-muted">
        Not matched: {d.noDepositAsset.count} products whose deposit asset our data does not state (
        {d.noDepositAsset.providers.join(', ')}), so they are not listed under any token; see{' '}
        <Link href="/vaults" className="text-ink underline decoration-s3 underline-offset-2">
          Vaults
        </Link>{' '}
        by unit instead. {hiddenParts.length ? `Left out: ${hiddenParts.join('; ')}.` : ''} Facts
        from each source as of the date on its row, not advice.
      </p>
    </>
  );
}
