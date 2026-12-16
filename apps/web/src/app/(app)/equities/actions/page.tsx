import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { ActionsTable, type ActionToken } from '@/components/equities/actions-table';
import { FilterMenus } from '@/components/filter-menus';
import { BUTTON_SECONDARY, PageHeader } from '@/components/page-header';
import { TableCardSkeleton } from '@/components/skeletons/parts';
import { Card } from '@/components/ui';
import { getEquityGroups } from '@/lib/equities';
import {
  ACTION_PAGE_SIZE,
  ACTION_VIEWS,
  RECENT_DAYS,
  actionTypeLabel,
  actionsHref,
  getEquityActionsPage,
  pickActionsParams,
  type ActionView,
} from '@/lib/equity-actions';
import { date } from '@/lib/format';
import { equityLogo } from '@/lib/equity-logo';
import { JsonLd, collectionPageJsonLd, pageMetadata } from '@/lib/seo';

const DESCRIPTION =
  'Dividends, splits and other corporate actions on xStocks tokens from Backed: effective date, amount per share, withholding and multiplier change, with source.';

export const metadata: Metadata = pageMetadata({
  path: '/equities/actions',
  title: 'xStocks corporate actions: dividends, splits and spin-offs',
  description: DESCRIPTION,
});

const VIEW_LABEL: Record<ActionView, string> = {
  upcoming: 'Upcoming',
  recent: `Past ${RECENT_DAYS} days`,
};

export default function ActionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <JsonLd
        data={collectionPageJsonLd({
          name: 'xStocks corporate actions',
          description: DESCRIPTION,
          path: '/equities/actions',
          about: 'Corporate actions on tokenized stocks',
        })}
      />
      <PageHeader
        title="Corporate actions"
        exports={false}
        subtitle="Dividends, splits and other events on xStocks tokens, from Backed"
        actions={
          <Link href="/equities" className={BUTTON_SECONDARY}>
            All tokenized equities
          </Link>
        }
      />
      <Suspense
        fallback={
          <TableCardSkeleton
            label="Loading corporate actions"
            h={[5200, 4600, 4400, 4400]}
            filter={[120, 80, 72, 72]}
            rowH={[104, 72, 72, 72]}
          />
        }
      >
        <Body searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Body({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const p = pickActionsParams(await searchParams);
  const [d, g] = await Promise.all([getEquityActionsPage(p), getEquityGroups()]);
  const tokens = new Map<string, ActionToken>();
  for (const r of d.rows) {
    const key = r.symbol.toLowerCase();
    const e = g.tokens.get(key);
    if (e && !tokens.has(key)) {
      const logo = e.logoSlug ?? e.slug;
      tokens.set(key, { slug: e.slug, name: e.name, logo: equityLogo(logo) });
    }
  }
  const href = (patch: Partial<typeof p>) => actionsHref(p, { page: 1, ...patch });
  const from = d.total ? (d.page - 1) * ACTION_PAGE_SIZE + 1 : 0;
  const to = Math.min(d.total, d.page * ACTION_PAGE_SIZE);
  return (
    <>
      <Card>
        <div className="flex flex-col gap-3 p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:p-5 lg:px-7">
          <div
            role="group"
            aria-label="Period"
            className="inline-flex self-start rounded-full bg-tile p-1"
          >
            {ACTION_VIEWS.map((v) => (
              <Link
                key={v}
                href={actionsHref(p, { view: v, type: undefined, page: 1 })}
                scroll={false}
                aria-current={v === p.view ? 'page' : undefined}
                className={`inline-flex h-11 items-center rounded-full px-4 text-[14px] transition-[color,background-color,scale] duration-150 active:scale-[0.96] lg:h-9 ${
                  v === p.view
                    ? 'border border-rule bg-surface text-ink'
                    : 'border border-transparent text-muted hover:text-ink'
                }`}
              >
                {VIEW_LABEL[v]}
              </Link>
            ))}
          </div>
          <FilterMenus
            menus={[
              {
                key: 'type',
                label: 'Type',
                allLabel: 'All types',
                clear: href({ type: undefined }),
                options: d.types.map((t) => ({
                  value: t.type,
                  label: actionTypeLabel(t.type),
                  href: href({ type: t.type }),
                  count: t.count,
                })),
              },
            ]}
            selected={{ type: p.type ?? '' }}
            reset={p.type ? href({ type: undefined }) : null}
          />
        </div>
        {d.rows.length ? (
          <>
            <p className="border-t border-rule px-4 py-3 text-[13px] text-muted tabular-nums sm:px-5 lg:px-7">
              {d.total.toLocaleString('en-US')} {d.total === 1 ? 'event' : 'events'}
              {p.type ? `, ${actionTypeLabel(p.type).toLowerCase()} only` : ''},{' '}
              {p.view === 'upcoming' ? 'effective after now' : `past ${RECENT_DAYS} days`}
            </p>
            <ActionsTable rows={d.rows} tokens={tokens} />
            {d.pages > 1 ? (
              <nav
                aria-label="Pages"
                className="flex items-center justify-between gap-3 border-t border-rule px-4 py-3 text-[13px] text-muted sm:px-5 lg:px-7"
              >
                <PageLink to={actionsHref(p, { page: d.page - 1 })} disabled={d.page <= 1}>
                  Previous
                </PageLink>
                <span className="text-center tabular-nums">
                  {from.toLocaleString('en-US')} to {to.toLocaleString('en-US')} of{' '}
                  {d.total.toLocaleString('en-US')}
                </span>
                <PageLink to={actionsHref(p, { page: d.page + 1 })} disabled={d.page >= d.pages}>
                  Next
                </PageLink>
              </nav>
            ) : null}
          </>
        ) : (
          <div className="border-t border-rule px-4 py-10 text-center sm:px-5 lg:px-7">
            <p className="text-[15px] text-ink">
              {d.fetchedAt === null
                ? 'The corporate actions have not been indexed yet'
                : p.view === 'upcoming'
                  ? `No upcoming ${p.type ? `${actionTypeLabel(p.type).toLowerCase()} events` : 'corporate actions'}`
                  : `No ${p.type ? `${actionTypeLabel(p.type).toLowerCase()} events` : 'corporate actions'} in the past ${RECENT_DAYS} days`}
            </p>
            {p.type ? (
              <Link
                href={actionsHref(p, { type: undefined, page: 1 })}
                className="mt-2 inline-flex h-11 items-center text-[14px] text-muted underline underline-offset-4 hover:text-ink"
              >
                Show all types
              </Link>
            ) : null}
          </div>
        )}
      </Card>
      <p className="text-[13px] text-muted">
        Source: Backed&apos;s public xStocks API (<span className="font-mono">api.xstocks.fi</span>
        ), corporate actions of every xStocks token. Only xStocks is listed: the feeds we read for
        Robinhood, Coinbase, Ondo and Backpack Securities carry no corporate actions (Backpack
        Securities’ terms reinvest dividends into more of the underlying asset). Times are UTC.
        Events Backed cancelled carry no date and are left out; a corrected event shows its latest
        version. Upcoming means effective after now; the past view covers the last {
          RECENT_DAYS
        }{' '}
        days. The multiplier is the number of underlying shares one token stands for: a cash
        dividend is reinvested net of withholding by raising it, so balances grow with no transfer.
        A dash means Backed&apos;s feed gives no multiplier for that event yet. Each token&apos;s
        page has its full history.
        {d.fetchedAt ? ` As of ${date(d.fetchedAt)}, ${d.fetchedAt.slice(11, 16)} UTC.` : ''}
      </p>
    </>
  );
}

function PageLink({ to, disabled, children }: { to: string; disabled: boolean; children: string }) {
  const cls =
    'inline-flex h-11 items-center rounded-full border border-rule px-4 text-[14px] lg:h-9';
  if (disabled)
    return (
      <span aria-disabled className={`${cls} text-faint`}>
        {children}
      </span>
    );
  return (
    <Link
      href={to}
      scroll={false}
      className={`${cls} bg-surface text-ink transition-[border-color,scale] duration-150 hover:border-s3 active:scale-[0.96]`}
    >
      {children}
    </Link>
  );
}
