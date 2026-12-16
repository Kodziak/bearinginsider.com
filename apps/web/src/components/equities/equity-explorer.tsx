'use client';

import { Search, X } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import {
  countFacets,
  equitiesHref,
  pickEquityParams,
  queryEquities,
  unpackEquities,
  type EquityParams,
  type FirstEquities,
  type PackedEquities,
} from '@/lib/equities-list';
import { useRest } from '@/lib/use-rest';
import { EquityFilters, type Facet } from './equity-filters';
import { EquityTable, type EquityColumns } from './equity-table';

/** How long typing waits before the URL follows (the list itself updates on every key). */
const URL_DEBOUNCE_MS = 250;

const currentParams = () =>
  pickEquityParams(Object.fromEntries(new URLSearchParams(window.location.search)));

/**
 * The /equities list as one client island. The page brings the rows it shows; the whole list follows
 * once (lib/use-rest.ts), so search, filters, sort and paging run in the browser and never reload. The URL stays the source of
 * truth: changes are written with the History API (push for filters, sort and paging, replace
 * while typing), which Next.js syncs into useSearchParams, so back and forward, shared links and
 * a hard reload all show the same list. Every control is still a real link with the same href,
 * so new tabs and browsers without JavaScript keep working.
 */
export function EquityExplorer({
  first,
  issuers,
  chains,
  columns,
}: {
  /** The rows this URL shows, and the counts around them. */
  first: FirstEquities;
  issuers: Facet[];
  chains: Facet[];
  /** Optional columns with data behind them; the others stay out of the table. */
  columns: EquityColumns;
}) {
  const sp = useSearchParams();
  const urlP = useMemo(() => pickEquityParams(Object.fromEntries(sp.entries())), [sp]);

  // The box holds what is typed right away; the URL catches up after a pause.
  const [q, setQ] = useState(urlP.q);
  const written = useRef(urlP.q);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    // Back, forward or a link changed q: show it in the box.
    if (urlP.q !== written.current) {
      written.current = urlP.q;
      setQ(urlP.q);
    }
  }, [urlP.q]);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const typed = q.trim().slice(0, 80);
  const p: EquityParams = useMemo(
    () => (typed === urlP.q ? urlP : { ...urlP, q: typed, page: 1 }),
    [urlP, typed],
  );
  // Rendering the table can lag a keystroke behind; the input never does.
  const deferred = useDeferredValue(p);
  // Anything but the rows the page came with needs the whole list.
  const atStart = equitiesHref(p) === first.href;
  const all = useRest<PackedEquities>('/list-data/equities', !atStart);
  const stocks = useMemo(() => (all ? unpackEquities(all) : null), [all]);
  const firstRows = useMemo(
    () => queryEquities(unpackEquities(first.packed), { ...first.params, page: 1 }).rows,
    [first],
  );
  const result = useMemo(
    () => (stocks ? queryEquities(stocks, deferred) : { ...first, rows: firstRows }),
    [stocks, deferred, first, firstRows],
  );
  const counts = useMemo(
    () => (stocks ? countFacets(stocks, p, issuers, chains) : first.counts),
    [stocks, p, issuers, chains, first],
  );
  // What the rows on screen answer: the URL's filters once the list is here.
  const shown = stocks ? deferred : first.params;

  const writeQuery = useCallback((value: string) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      const next = value.trim().slice(0, 80);
      if (next === currentParams().q) return;
      written.current = next;
      window.history.replaceState(null, '', equitiesHref(currentParams(), { q: next, page: 1 }));
    }, URL_DEBOUNCE_MS);
  }, []);

  const flushQuery = useCallback(() => {
    if (!timer.current) return;
    clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const top = useRef<HTMLDivElement>(null);

  /** Apply a link in place: plain left clicks only, so new tabs and windows still work. */
  const go = useCallback(
    (e: MouseEvent<HTMLAnchorElement>, href: string) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
        return;
      e.preventDefault();
      flushQuery();
      const nextQ = new URL(href, window.location.origin).searchParams.get('q') ?? '';
      written.current = nextQ;
      if (nextQ !== q.trim()) setQ(nextQ);
      window.history.pushState(null, '', href);
    },
    [flushQuery, q],
  );

  const goPage = useCallback(
    (e: MouseEvent<HTMLAnchorElement>, href: string) => {
      go(e, href);
      if (!e.defaultPrevented) return;
      const el = top.current;
      if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start' });
    },
    [go],
  );

  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      input.current?.focus();
      input.current?.select();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const setSearch = (value: string) => {
    setQ(value);
    writeQuery(value);
  };

  const stale = deferred !== p || (!stocks && !atStart);

  return (
    <div ref={top} className="scroll-mt-4">
      <div className="flex flex-col-reverse gap-3 px-4 py-4 sm:px-5 lg:flex-row lg:items-center lg:justify-between lg:gap-4 lg:px-7">
        <EquityFilters
          p={p}
          counts={counts}
          issuers={issuers}
          chains={chains}
          defi={columns.defi}
          onNavigate={go}
        />
        <form
          action="/equities"
          role="search"
          className="flex min-w-0 lg:w-[360px] lg:shrink-0"
          onSubmit={(e) => {
            e.preventDefault();
            input.current?.blur();
          }}
        >
          <HiddenParams p={p} />
          <label className="group flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full border border-rule bg-surface pr-1.5 pl-4 transition-[border-color] duration-150 focus-within:border-s3">
            <Search size={16} aria-hidden className="shrink-0 text-faint" />
            <span className="sr-only">Search stocks and tokens</span>
            <input
              ref={input}
              type="search"
              name="q"
              value={q}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && q) {
                  e.preventDefault();
                  setSearch('');
                }
              }}
              placeholder="Company, ticker, token or ISIN"
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="search"
              className="min-w-0 flex-1 bg-transparent text-[16px] text-ink outline-none placeholder:text-faint md:text-[14px] [&::-webkit-search-cancel-button]:hidden"
            />
            {q ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setSearch('');
                  input.current?.focus();
                }}
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted transition-[color,background-color] duration-150 hover:bg-wash hover:text-ink"
              >
                <X size={15} aria-hidden />
              </button>
            ) : (
              <kbd
                aria-hidden
                className="mr-1.5 hidden h-6 min-w-6 items-center justify-center rounded-md border border-rule px-1.5 font-mono text-[12px] text-faint lg:inline-flex"
              >
                /
              </kbd>
            )}
          </label>
        </form>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-rule px-4 py-3 text-[13px] text-muted sm:px-5 lg:px-7">
        <span className="tabular-nums" aria-live="polite">
          {result.total.toLocaleString('en-US')} of {first.stocks.toLocaleString('en-US')} stocks
          and funds
          {shown.q ? ` matching “${shown.q}”` : ''}
        </span>
        {p.all ? (
          <NavLink href={equitiesHref(p, { all: false, page: 1 })} onNavigate={go}>
            Hide tokens with no supply
          </NavLink>
        ) : result.hidden ? (
          <NavLink href={equitiesHref(p, { all: true, page: 1 })} onNavigate={go}>
            Show {result.hidden.toLocaleString('en-US')} with no supply
          </NavLink>
        ) : null}
      </div>
      <div
        aria-busy={stale}
        className={`transition-opacity duration-150 ${stale ? 'opacity-70' : ''}`}
      >
        {result.rows.length ? (
          <EquityTable rows={result.rows} p={shown} columns={columns} onNavigate={go} />
        ) : (
          <div className="border-t border-rule px-4 py-12 text-center sm:px-7 sm:py-16">
            <p className="text-[15px] text-ink">
              {shown.q ? `Nothing matches “${shown.q}”` : 'Nothing matches these filters'}
            </p>
            <p className="mt-1 text-[14px] text-muted">
              {result.hidden && !p.all
                ? `${result.hidden.toLocaleString('en-US')} more have only tokens with no supply, hidden.`
                : shown.q
                  ? 'Try a ticker such as TSLA, or an ISIN.'
                  : 'Remove a filter to widen the list.'}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {result.hidden && !p.all ? (
                <NavLink pill href={equitiesHref(p, { all: true, page: 1 })} onNavigate={go}>
                  Show tokens with no supply
                </NavLink>
              ) : null}
              <NavLink pill href="/equities" onNavigate={go}>
                Clear search and filters
              </NavLink>
            </div>
          </div>
        )}
      </div>
      {result.pages > 1 ? (
        <nav
          aria-label="Pages"
          className="flex items-center justify-between gap-3 border-t border-rule px-4 py-3 text-[13px] text-muted sm:px-5 lg:px-7"
        >
          <PageLink p={shown} to={result.page - 1} disabled={result.page <= 1} onNavigate={goPage}>
            Previous
          </PageLink>
          <span className="tabular-nums">
            Page {result.page} of {result.pages}
          </span>
          <PageLink
            p={shown}
            to={result.page + 1}
            disabled={result.page >= result.pages}
            onNavigate={goPage}
          >
            Next
          </PageLink>
        </nav>
      ) : null}
    </div>
  );
}

/** Carries the active filters through a no-JavaScript search submit. */
function HiddenParams({ p }: { p: EquityParams }) {
  return (
    <>
      {p.sort !== 'tvl' || p.dir !== 'desc' ? (
        <>
          <input type="hidden" name="sort" value={p.sort} />
          <input type="hidden" name="dir" value={p.dir} />
        </>
      ) : null}
      {p.all ? <input type="hidden" name="all" value="1" /> : null}
      {p.issuer ? <input type="hidden" name="issuer" value={p.issuer} /> : null}
      {p.chain ? <input type="hidden" name="chain" value={p.chain} /> : null}
      {p.exchange ? <input type="hidden" name="exchange" value={p.exchange} /> : null}
      {p.status ? <input type="hidden" name="status" value={p.status} /> : null}
      {p.defi ? <input type="hidden" name="defi" value="1" /> : null}
    </>
  );
}

type Nav = (e: MouseEvent<HTMLAnchorElement>, href: string) => void;

function NavLink({
  href,
  onNavigate,
  pill = false,
  children,
}: {
  href: string;
  onNavigate: Nav;
  pill?: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      scroll={false}
      onClick={(e) => onNavigate(e, href)}
      className={
        pill
          ? 'inline-flex h-11 items-center rounded-full border border-rule bg-surface px-4 text-[14px] text-ink transition-[border-color,scale] duration-150 hover:border-s3 active:scale-[0.96] lg:h-9'
          : 'inline-flex min-h-11 items-center text-ink underline-offset-2 hover:underline lg:min-h-0'
      }
    >
      {children}
    </Link>
  );
}

function PageLink({
  p,
  to,
  disabled,
  onNavigate,
  children,
}: {
  p: EquityParams;
  to: number;
  disabled: boolean;
  onNavigate: Nav;
  children: string;
}) {
  const cls =
    'inline-flex h-11 items-center rounded-full border border-rule px-4 text-[14px] lg:h-9';
  if (disabled)
    return (
      <span aria-disabled className={`${cls} text-faint`}>
        {children}
      </span>
    );
  const href = equitiesHref(p, { page: to });
  return (
    <Link
      href={href}
      scroll={false}
      onClick={(e) => onNavigate(e, href)}
      className={`${cls} bg-surface text-ink transition-[border-color,scale] duration-150 hover:border-s3 active:scale-[0.96]`}
    >
      {children}
    </Link>
  );
}
