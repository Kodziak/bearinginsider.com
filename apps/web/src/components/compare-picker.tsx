'use client';

import { Check, Link2, Plus, Search, X } from 'lucide-react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useDeferredValue, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { useCompareSelection, writeCompare } from '@/components/compare-toggle';

export interface PickItem {
  slug: string;
  name: string;
  /** "Morpho · Ethereum · Lending" */
  meta: string;
  /** Lowercased name, provider, curator, chains, category: what the search matches. */
  haystack: string;
  apy: string;
  tvl: string;
  logo: string | null;
}

const SHOWN = 8;

/**
 * Search and pick vaults for /compare. The URL holds the selection (shareable), and every change is
 * mirrored into the compare tray's list so the two never disagree. Navigation runs in a transition,
 * so the current table stays on screen until the new one is ready.
 */
export function ComparePicker({
  items,
  selected,
  max,
  explicit = false,
}: {
  items: PickItem[];
  /** Slugs in the URL, in order. */
  selected: string[];
  max: number;
  /** The URL carries `slugs` (even empty): it is the selection, and the tray follows it. */
  explicit?: boolean;
}) {
  const router = useRouter();
  const tray = useCompareSelection();
  const [pending, start] = useTransition();
  const [q, setQ] = useState('');
  const [focused, setFocused] = useState(false);
  const query = useDeferredValue(q.trim().toLowerCase());
  const input = useRef<HTMLInputElement>(null);
  const by = useMemo(() => new Map(items.map((i) => [i.slug, i])), [items]);

  // An empty URL opens with whatever the tray holds, so "Compare" from anywhere lands here filled.
  const arrived = useRef(false);
  useEffect(() => {
    if (explicit || arrived.current || selected.length > 0 || tray.length === 0) return;
    arrived.current = true;
    router.replace(`/compare?slugs=${tray.map(encodeURIComponent).join(',')}`, { scroll: false });
  }, [router, explicit, selected.length, tray]);

  // Links on the page (Remove from comparison) change only the URL. When the URL names the
  // selection, the tray follows it, so removing the last vault does not refill it from the tray.
  const key = selected.join(',');
  const synced = useRef<string | null>(null);
  useEffect(() => {
    if (!explicit || synced.current === key) return;
    synced.current = key;
    writeCompare(key ? key.split(',') : []);
  }, [explicit, key]);

  const go = (next: string[]) => {
    writeCompare(next);
    // The chart ranges and start stay as they are; only the selection changes.
    const view = new URLSearchParams(window.location.search);
    view.delete('slugs');
    const rest = view.toString() ? `&${view.toString().replace(/%2C/gi, ',')}` : '';
    start(() =>
      router.replace(
        next.length
          ? `/compare?slugs=${next.map(encodeURIComponent).join(',')}${rest}`
          : '/compare',
        { scroll: false },
      ),
    );
  };
  const add = (slug: string) => {
    if (selected.includes(slug) || selected.length >= max) return;
    go([...selected, slug]);
    setQ('');
    input.current?.focus();
  };
  const remove = (slug: string) => go(selected.filter((s) => s !== slug));

  const results = useMemo(() => {
    const words = query.split(/\s+/).filter(Boolean);
    const list = words.length
      ? items.filter((i) => words.every((w) => i.haystack.includes(w)))
      : items; // already ordered by TVL
    return list.slice(0, SHOWN);
  }, [items, query]);
  const full = selected.length >= max;

  return (
    <section className="rounded-[20px] border border-rule bg-surface" aria-busy={pending}>
      <div className="px-4 pt-5 sm:px-5 lg:px-7 lg:pt-6">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-[17px] font-medium tracking-[-0.01em] text-ink">
            {selected.length ? 'Vaults in this comparison' : 'Pick vaults to compare'}
          </h2>
          <span className="flex items-center gap-3 text-[13px] text-muted tabular-nums">
            <span>
              {selected.length} of {max}
              {selected.length === 1 ? ' · add one more' : ''}
            </span>
            {selected.length ? <CopyLink /> : null}
          </span>
        </div>

        {selected.length ? (
          <ul className="mt-3 flex flex-wrap gap-2">
            {selected.map((slug) => {
              const it = by.get(slug);
              return (
                <li key={slug}>
                  <span className="inline-flex h-9 items-center gap-2 rounded-full border border-rule bg-wash pr-1 pl-1.5 text-[14px] text-ink transition-[opacity,scale] duration-200 ease-enter starting:scale-95 starting:opacity-0">
                    <Logo src={it?.logo ?? null} name={it?.name ?? slug} size={24} />
                    <span className="max-w-[16rem] truncate">{it?.name ?? slug}</span>
                    <button
                      type="button"
                      onClick={() => remove(slug)}
                      aria-label={`Remove ${it?.name ?? slug}`}
                      className="relative inline-flex size-7 items-center justify-center rounded-full text-muted transition-[color,background-color] duration-150 before:absolute before:-inset-1 hover:bg-tile hover:text-ink"
                    >
                      <X size={14} aria-hidden />
                    </button>
                  </span>
                </li>
              );
            })}
            {selected.length > 1 ? (
              <li>
                <button
                  type="button"
                  onClick={() => go([])}
                  className="inline-flex h-9 items-center px-2 text-[14px] text-muted transition-colors duration-150 hover:text-ink"
                >
                  Clear all
                </button>
              </li>
            ) : null}
          </ul>
        ) : null}

        <label className="relative mt-4 block">
          <span className="sr-only">Search vaults</span>
          <Search
            size={16}
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-faint"
          />
          <input
            ref={input}
            type="search"
            value={q}
            disabled={full}
            onChange={(e) => setQ(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && results[0] && !selected.includes(results[0].slug))
                add(results[0].slug);
            }}
            placeholder={
              full
                ? `${max} vaults is the most a comparison holds. Remove one to add another.`
                : 'Name, provider, curator or chain'
            }
            className="h-11 w-full rounded-xl border border-rule bg-surface pr-3 pl-10 text-[16px] text-ink transition-[border-color] duration-150 outline-none placeholder:text-faint hover:border-s3 focus:border-ink disabled:cursor-not-allowed disabled:bg-wash md:text-[14px]"
          />
        </label>
      </div>

      {/* With vaults picked, suggestions stay folded until the search is used, so the table sits
          right under the chips. */}
      {full || (selected.length > 0 && !focused && !q) ? (
        <div className="h-5" />
      ) : (
        <div className="mt-2 pb-2">
          <p className="px-4 pt-2 pb-1 text-[12px] text-faint sm:px-5 lg:px-7">
            {query
              ? results.length
                ? `Matches, largest first`
                : 'No vault matches. Try a provider, curator or chain.'
              : 'Largest by TVL'}
          </p>
          <ul className="@container">
            {results.map((it) => {
              const on = selected.includes(it.slug);
              return (
                <li key={it.slug}>
                  <button
                    type="button"
                    disabled={on}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => add(it.slug)}
                    className="group flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left transition-colors duration-150 hover:bg-wash disabled:cursor-default disabled:hover:bg-transparent sm:px-5 lg:px-7"
                  >
                    <Logo src={it.logo} name={it.name} size={32} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] text-ink">{it.name}</span>
                      <span className="block truncate text-[12px] text-muted">{it.meta}</span>
                    </span>
                    {/* Narrow: APY over TVL in one column. Wide: two columns. */}
                    <span className="flex shrink-0 flex-col items-end font-mono tabular-nums @min-[520px]:flex-row @min-[520px]:items-center">
                      <span className="text-[13px] text-ink @min-[520px]:w-20 @min-[520px]:text-right">
                        {it.apy}
                      </span>
                      <span className="text-[12px] text-muted @min-[520px]:w-20 @min-[520px]:text-right @min-[520px]:text-[13px]">
                        {it.tvl}
                      </span>
                    </span>
                    <span
                      className={`inline-flex size-8 shrink-0 items-center justify-center rounded-full border transition-[color,background-color,border-color] duration-150 ${
                        on
                          ? 'border-ink bg-ink text-white'
                          : 'border-rule text-ink group-hover:border-s3'
                      }`}
                      aria-hidden
                    >
                      {on ? <Check size={15} /> : <Plus size={15} />}
                    </span>
                    <span className="sr-only">{on ? 'Already added' : 'Add'}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}

function Logo({ src, name, size }: { src: string | null; name: string; size: number }) {
  return src ? (
    <Image
      src={src}
      alt=""
      width={size}
      height={size}
      unoptimized
      className="shrink-0 rounded-full bg-surface object-contain outline-1 -outline-offset-1 outline-[#14151714]"
      style={{ width: size, height: size }}
    />
  ) : (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-tile text-[11px] font-medium text-muted"
      style={{ width: size, height: size }}
    >
      {name.slice(0, 2)}
    </span>
  );
}

/**
 * Copies the page address: the URL holds the selection and the chart ranges, so the link opens
 * this same comparison.
 */
function CopyLink() {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(window.location.href).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
      className="inline-flex min-h-11 items-center gap-1.5 rounded-full text-[13px] text-ink transition-[color,translate,scale] duration-150 hover:underline hover:decoration-s3 hover:underline-offset-2 active:scale-[0.96] sm:min-h-0"
    >
      {done ? <Check size={13} aria-hidden /> : <Link2 size={13} aria-hidden />}
      <span aria-live="polite">{done ? 'Link copied' : 'Copy link'}</span>
    </button>
  );
}
