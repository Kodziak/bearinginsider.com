'use client';

import {
  ArrowRight,
  BookOpen,
  Building2,
  CalendarDays,
  ChartCandlestick,
  Columns3,
  Coins,
  Compass,
  Landmark,
  LayoutDashboard,
  Layers,
  Lock,
  type LucideIcon,
  Repeat,
  Search,
  ShieldAlert,
  Star,
  Wallet,
  Workflow,
  X,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from 'react';
import { useNavHref } from '@/components/nav-links';
import { Avatar } from '@/components/ui';
import { ADDRESS, KIND_LABEL, search, type SearchItem } from '@/lib/search';

const PAGE_ICON: Record<string, LucideIcon> = {
  '/overview': LayoutDashboard,
  '/compare': Columns3,
  '/vaults': Layers,
  '/markets': Landmark,
  '/leveraged-yield': Repeat,
  '/fixed-rates': Lock,
  '/changes': Coins,
  '/incidents': ShieldAlert,
  '/providers': Building2,
  '/routes': Compass,
  '/strategies': Workflow,
  '/watchlist': Star,
  '/methodology': BookOpen,
  '/equities': ChartCandlestick,
  '/equities/actions': CalendarDays,
};

/** Logo or initials for entities, a line icon for pages and actions. */
function Mark({ item, address }: { item: SearchItem; address: boolean }) {
  if (item.k !== 'page') {
    return <Avatar text={item.a ?? ''} src={item.i} tone="soft" size={28} />;
  }
  const Icon =
    address || item.h === WALLET_ACTION
      ? Wallet
      : (PAGE_ICON[item.h.split('?')[0] ?? ''] ?? Search);
  return (
    <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-tile text-muted">
      <Icon size={15} />
    </span>
  );
}

const OPEN_EVENT = 'bearing:open-search';

/** Opens the palette from anywhere, for triggers outside the topbar (the mobile menu). */
export const openSearch = () => window.dispatchEvent(new Event(OPEN_EVENT));

const WALLET_ACTION = '#address';

const QUICK: SearchItem[] = [
  { k: 'page', l: 'Overview', s: 'Tracked TVL, APY against T-bills', h: '/overview' },
  { k: 'page', l: 'Vaults', s: 'Every tracked product', h: '/vaults' },
  { k: 'page', l: 'Markets', s: 'Morpho markets and Tydro reserves', h: '/markets' },
  { k: 'page', l: 'Leveraged yield', s: 'Looping a product as collateral', h: '/leveraged-yield' },
  { k: 'page', l: 'Fixed rates', s: 'Pendle principal tokens to expiry', h: '/fixed-rates' },
  { k: 'page', l: 'Equities', s: 'Tokenized stocks and funds by issuer', h: '/equities' },
  { k: 'page', l: 'Compare', s: 'Compare vaults side by side', h: '/compare' },
  { k: 'page', l: 'Strategies', s: 'Plan where an asset goes and what it earns', h: '/strategies' },
  { k: 'page', l: 'Watchlist', s: 'Products you saved and what changed on them', h: '/watchlist' },
  { k: 'page', l: 'Changes', s: 'Recently launched products and TVL moves', h: '/changes' },
  { k: 'page', l: 'Incidents', s: 'Detected events and documented incidents', h: '/incidents' },
  { k: 'page', l: 'Providers', s: 'Who issues or runs each product', h: '/providers' },
  {
    k: 'page',
    l: 'Look up a wallet address',
    s: 'Paste a 0x address to see its positions',
    h: WALLET_ACTION,
  },
];

let indexPromise: Promise<SearchItem[]> | null = null;
const loadIndex = () =>
  (indexPromise ??= fetch('/search-index')
    .then(async (response) => {
      if (!response.ok) throw new Error('Search index unavailable');
      const items: SearchItem[] = await response.json();
      if (!Array.isArray(items) || !items.length) throw new Error('Empty search index');
      return items;
    })
    .catch(() => {
      indexPromise = null;
      return [];
    }));

const noop = () => () => {};
const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** The topbar field. Looks like an input, opens the palette; shows the shortcut from md up. */
export function SearchTrigger() {
  const mac = useSyncExternalStore(noop, isMac, () => true);
  return (
    <button
      type="button"
      onClick={openSearch}
      onPointerEnter={() => void loadIndex()}
      aria-label="Search everything"
      aria-keyshortcuts="Meta+K Control+K"
      className="flex h-11 w-[260px] items-center gap-2.5 rounded-full border border-chrome-rule bg-white/[0.06] pr-2 pl-4 text-left text-[13px] text-chrome-muted transition-colors duration-150 hover:bg-white/10 hover:text-white min-[1400px]:w-[300px]"
    >
      <Search size={15} className="shrink-0" />
      <span className="flex-1 truncate">Search vaults, curators, markets or an address</span>
      <kbd className="rounded-full bg-white/10 px-2 py-0.5 font-sans text-[11px] text-chrome-muted">
        {mac ? '⌘K' : 'Ctrl K'}
      </kbd>
    </button>
  );
}

/** Phone and tablet: an icon in the topbar. */
export function SearchIconButton() {
  return (
    <button
      type="button"
      onClick={openSearch}
      aria-label="Search everything"
      className="inline-flex size-11 items-center justify-center rounded-full border border-chrome-rule text-white transition-transform duration-150 active:scale-[0.96]"
    >
      <Search size={19} />
    </button>
  );
}

/**
 * Cmd/Ctrl+K (or /) search across the platform: pages, vaults, providers, curators, Morpho markets
 * and Tydro reserves, plus any pasted address. The index is one JSON file loaded on first open.
 */
export function CommandPalette() {
  const router = useRouter();
  const hrefOf = useNavHref();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<SearchItem[] | null>(null);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [hint, setHint] = useState(false);

  useEffect(() => {
    const show = () => {
      if (dialog.current?.open) return;
      dialog.current?.showModal();
      setActive(0);
      setOpen(true);
      void loadIndex().then(setItems);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (dialog.current?.open) dialog.current.close();
        else show();
        return;
      }
      const t = e.target as HTMLElement | null;
      const typing = t?.closest('input, textarea, select, [contenteditable="true"]');
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        show();
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener(OPEN_EVENT, show);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(OPEN_EVENT, show);
    };
  }, []);

  const trimmed = q.trim();
  const address = ADDRESS.test(trimmed) ? trimmed.toLowerCase() : null;
  const results = useMemo<SearchItem[]>(() => {
    if (!trimmed) return QUICK;
    const found = items ? search(items.length ? items : QUICK, trimmed) : [];
    if (address)
      return [{ k: 'page', l: 'Open address', s: address, h: `/address/${address}` }, ...found];
    const vaults = items?.filter((i) => i.k === 'vault' && search([i], trimmed).length).length ?? 0;
    return vaults > 6
      ? [
          ...found,
          {
            k: 'page',
            l: `All vaults matching “${trimmed}”`,
            s: 'Open the vault list with this search',
            h: `/vaults?q=${encodeURIComponent(trimmed)}&all=1`,
          },
        ]
      : found;
  }, [items, trimmed, address]);

  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>(`[data-i="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const go = (item: SearchItem | undefined) => {
    if (!item) return;
    if (item.h === WALLET_ACTION) {
      setHint(true);
      input.current?.focus();
      return;
    }
    dialog.current?.close();
    router.push(hrefOf(item.h));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (results.length) setActive((a) => Math.min(results.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(results[active]);
    }
  };

  let lastKind: string | null = null;
  const heading = (item: SearchItem, i: number) => {
    const label = !trimmed ? 'Go to' : i === 0 && address ? 'Address' : KIND_LABEL[item.k];
    if (label === lastKind) return null;
    lastKind = label;
    return (
      <li
        key={`h-${label}`}
        role="presentation"
        className="px-3 pt-3 pb-1 text-[12px] text-faint first:pt-1"
      >
        {label}
      </li>
    );
  };

  return (
    <dialog
      ref={dialog}
      aria-label="Search"
      onClose={() => {
        setOpen(false);
        setHint(false);
        setQ('');
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
      className="motion-pop mx-auto mt-0 w-full max-w-none bg-surface p-0 text-ink backdrop:bg-ink/30 max-sm:h-dvh max-sm:max-h-dvh sm:mt-[12vh] sm:max-h-[70vh] sm:w-[min(640px,calc(100vw-32px))] sm:overflow-hidden sm:rounded-3xl sm:border sm:border-rule sm:shadow-[0_24px_64px_rgba(20,21,23,0.18)]"
    >
      {open ? (
        <div className="flex h-full max-h-[inherit] flex-col pb-[env(safe-area-inset-bottom)] sm:h-auto">
          <div className="flex h-14 shrink-0 items-center gap-3 border-b border-rule px-4">
            <Search size={18} className="shrink-0 text-faint" />
            <input
              ref={input}
              autoFocus
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
              role="combobox"
              aria-expanded="true"
              aria-controls="search-results"
              aria-activedescendant={results.length ? `search-opt-${active}` : undefined}
              aria-autocomplete="list"
              placeholder="Search vaults, curators, markets or an address"
              className="h-full min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-faint md:text-[15px]"
            />
            <button
              type="button"
              aria-label="Close search"
              onClick={() => dialog.current?.close()}
              className="-mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted hover:text-ink sm:hidden"
            >
              <X size={20} />
            </button>
            <kbd className="hidden rounded-full bg-tile px-2 py-0.5 font-sans text-[11px] text-muted sm:inline">
              Esc
            </kbd>
          </div>
          {items?.length === 0 ? (
            <div role="status" className="flex items-center gap-3 px-4 text-[14px] text-muted">
              Only shortcuts are available.
              <button
                type="button"
                className="min-h-11 text-accent hover:underline"
                onClick={() => {
                  setItems(null);
                  setActive(0);
                  input.current?.focus();
                  void loadIndex().then(setItems);
                }}
              >
                Retry search
              </button>
            </div>
          ) : null}
          <ul
            ref={list}
            id="search-results"
            role="listbox"
            aria-label="Results"
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2"
          >
            {results.map((item, i) => (
              <Fragment key={item.h + i}>
                {heading(item, i)}
                <li
                  id={`search-opt-${i}`}
                  data-i={i}
                  role="option"
                  aria-selected={i === active}
                  onPointerMove={() => setActive(i)}
                  onClick={() => go(item)}
                  className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 py-2 ${
                    i === active ? 'bg-wash' : ''
                  }`}
                >
                  <Mark item={item} address={i === 0 && !!address} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] text-ink">{item.l}</span>
                    <span className="block truncate text-[12px] text-muted">{item.s}</span>
                  </span>
                  {i === active ? (
                    <ArrowRight size={15} className="hidden shrink-0 text-muted sm:block" />
                  ) : null}
                </li>
              </Fragment>
            ))}
            {hint && !trimmed ? (
              <li className="px-3 py-2 text-[13px] text-muted">
                Paste a 0x address above. We show the positions it holds in tracked products.
              </li>
            ) : null}
            {trimmed && !results.length ? (
              <li className="px-3 py-8 text-center text-[14px] text-muted">
                {/\.eth$/i.test(trimmed)
                  ? 'ENS names are not looked up. Paste the 0x address instead.'
                  : /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmed)
                    ? 'Solana addresses are not supported: the address page reads EVM chains only.'
                    : items === null
                      ? 'Loading the index…'
                      : items.length
                        ? 'No matches. Try a ticker, curator name or contract address.'
                        : 'No matching shortcut.'}
              </li>
            ) : null}
          </ul>
          <div className="hidden shrink-0 items-center gap-4 border-t border-rule px-4 py-2.5 text-[12px] text-faint sm:flex">
            <span>
              <kbd className="rounded-full bg-tile px-2 py-0.5 font-sans">↑↓</kbd> to move
            </span>
            <span>
              <kbd className="rounded-full bg-tile px-2 py-0.5 font-sans">Enter</kbd> to open
            </span>
            <span className="ml-auto">Paste an address to see its positions</span>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
