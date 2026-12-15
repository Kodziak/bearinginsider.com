import 'server-only';
import { XSTOCKS_ACTIONS_SOURCE } from '@bearing/core';
import { sql } from 'drizzle-orm';
import { connection } from 'next/server';
import { getDb } from './db';
import { memoized } from './request-memo';

/**
 * Corporate actions of every xStocks token on one list (/equities/actions). Only Backed publishes
 * them. The snapshot is about 1 MB, so Postgres unpacks it once, keeps one row per event id, picks
 * the window and the page, and sends back only the fields the table shows.
 */

export const ACTION_VIEWS = ['upcoming', 'recent'] as const;
export type ActionView = (typeof ACTION_VIEWS)[number];
export const ACTION_PAGE_SIZE = 50;
/** The recent view looks back this far from now. */
export const RECENT_DAYS = 90;

export interface ActionsParams {
  view: ActionView;
  /** Backed's type, e.g. `CashDividend`. */
  type?: string;
  page: number;
}

export interface ActionListRow {
  id: string;
  symbol: string;
  type: string;
  status: string;
  effectiveAt: string;
  grossUsd: number | null;
  netUsd: number | null;
  withholdingTaxRate: number | null;
  multiplierOld: number | null;
  multiplierNew: number | null;
  fromUnits: number | null;
  toUnits: number | null;
}

export interface ActionsPage {
  rows: ActionListRow[];
  /** Rows in the view after the type filter. */
  total: number;
  pages: number;
  page: number;
  /** Types in the view with their counts, ignoring the type filter. */
  types: { type: string; count: number }[];
  fetchedAt: string | null;
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export function pickActionsParams(
  sp: Record<string, string | string[] | undefined>,
): ActionsParams {
  const type = one(sp.type)?.trim().slice(0, 40);
  return {
    view: ACTION_VIEWS.find((v) => v === one(sp.view)) ?? 'upcoming',
    ...(type ? { type } : {}),
    page: Math.max(1, Math.floor(Number(one(sp.page))) || 1),
  };
}

/** Href for /equities/actions with `next` merged over the current params; defaults are left out. */
export function actionsHref(p: ActionsParams, next: Partial<ActionsParams> = {}): string {
  const m = { ...p, ...next };
  const q = new URLSearchParams();
  if (m.view !== 'upcoming') q.set('view', m.view);
  if (m.type) q.set('type', m.type);
  if (m.page > 1) q.set('page', String(m.page));
  const s = q.toString();
  return `/equities/actions${s ? `?${s}` : ''}`;
}

const TYPE_LABEL: Record<string, string> = {
  CashDividend: 'Cash dividend',
  StockDividend: 'Stock dividend',
  ForwardSplit: 'Forward split',
  ReverseSplit: 'Reverse split',
  UnitSplit: 'Unit split',
  SpinOff: 'Spin-off',
  StockMerger: 'Stock merger',
};
export const actionTypeLabel = (t: string) =>
  TYPE_LABEL[t] ?? t.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());

interface Raw {
  types: { type: string; count: number }[] | null;
  total: number;
  rows: ActionListRow[] | null;
  fetchedAt: string | null;
}

async function load(p: ActionsParams): Promise<ActionsPage> {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const fromIso = new Date(now - RECENT_DAYS * 86_400_000).toISOString();
  const upcoming = p.view === 'upcoming';
  const type = p.type ?? null;
  const offset = (p.page - 1) * ACTION_PAGE_SIZE;
  // A failed read throws: caught here it read as "not indexed yet", with no date, and was memoised.
  const r = (await getDb().execute(sql`
      with s as (
        select payload, fetched_at from api_snapshots where source = ${XSTOCKS_ACTIONS_SOURCE}
        order by fetched_at desc limit 1
      ),
      -- The same event can sit in both lists with another version: the later one wins. Cancelled
      -- events carry no date and drop out here.
      a as (
        select distinct on (e->>'id')
          e->>'id' as id, e->>'symbol' as symbol, e->>'type' as type, e->>'status' as status,
          (e->>'effectiveAt')::timestamptz as at,
          (e->>'grossUsd')::float8 as gross, (e->>'netUsd')::float8 as net,
          (e->>'withholdingTaxRate')::float8 as wh,
          (e->>'multiplierOld')::float8 as mo, (e->>'multiplierNew')::float8 as mn,
          (e->>'fromUnits')::float8 as fu, (e->>'toUnits')::float8 as tu
        from s,
          jsonb_array_elements(
            coalesce(s.payload->'upcoming', '[]'::jsonb) || coalesce(s.payload->'history', '[]'::jsonb)
          ) with ordinality as t(e, ord)
        where e->>'effectiveAt' is not null
        order by e->>'id', ord desc
      ),
      f as materialized (
        select * from a
        where ${upcoming}::boolean
          and at > ${nowIso}::timestamptz
          or not ${upcoming}::boolean
          and at <= ${nowIso}::timestamptz and at > ${fromIso}::timestamptz
      ),
      g as (select * from f where ${type}::text is null or type = ${type}::text)
      select
        (select fetched_at from s) as "fetchedAt",
        (select count(*)::int from g) as total,
        (select json_agg(json_build_object('type', type, 'count', n) order by n desc, type)
           from (select type, count(*)::int as n from f group by type) x) as types,
        (select json_agg(json_build_object(
            'id', id, 'symbol', symbol, 'type', type, 'status', status,
            'effectiveAt', to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
            'grossUsd', gross, 'netUsd', net, 'withholdingTaxRate', wh,
            'multiplierOld', mo, 'multiplierNew', mn, 'fromUnits', fu, 'toUnits', tu
          ) order by o)
         from (
           select *, row_number() over (
             order by case when ${upcoming}::boolean then at end asc,
                      case when not ${upcoming}::boolean then at end desc, symbol, id
           ) as o
           from g
           order by o limit ${ACTION_PAGE_SIZE} offset ${offset}
         ) y) as rows`)) as unknown as Raw[];
  const raw: Raw | undefined = r[0];
  const total = raw?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / ACTION_PAGE_SIZE));
  return {
    rows: raw?.rows ?? [],
    total,
    pages,
    page: Math.min(p.page, pages),
    types: raw?.types ?? [],
    fetchedAt: raw?.fetchedAt ? new Date(raw.fetchedAt).toISOString() : null,
  };
}

export async function getEquityActionsPage(p: ActionsParams): Promise<ActionsPage> {
  await connection();
  const first = await memoized(
    `equity-actions:${p.view}:${p.type ?? ''}:${p.page}`,
    () => load(p),
    60_000,
  );
  // A page past the end shows the last page.
  if (first.total > 0 && !first.rows.length && p.page > first.pages) {
    return getEquityActionsPage({ ...p, page: first.pages });
  }
  return first;
}
