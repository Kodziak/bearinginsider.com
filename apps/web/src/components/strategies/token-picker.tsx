'use client';

import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Avatar } from '@/components/ui';
import { FAMILY_ORDER } from '@/lib/asset-routes';
import { chainLabel, initials, pct } from '@/lib/format';
import type { Catalog } from '@/lib/strategy/catalog';
import type { Token } from '@/lib/strategy/model';
import { INPUT } from './fields';
import { price } from './text';

const SHOWN = 40;

/** Every token something in the data takes, with the number of places for it. Most places first. */
export function TokenPicker({
  cat,
  onPick,
  without,
  startWith,
}: {
  cat: Catalog;
  onPick: (t: Token) => void;
  without?: string;
  /** Tokens listed before the rest, such as the same one on other chains. */
  startWith?: (t: Token) => boolean;
}) {
  const [q, setQ] = useState('');
  const rows = useMemo(() => {
    const count = (t: Token) => cat.placesFor(t.key).length;
    return [...cat.tokens.values()]
      .filter((t) => t.key !== without)
      .map((t) => ({ t, n: count(t), first: startWith?.(t) ? 0 : 1 }))
      .toSorted(
        (a, b) =>
          a.first - b.first ||
          b.n - a.n ||
          FAMILY_ORDER.indexOf(a.t.family) - FAMILY_ORDER.indexOf(b.t.family) ||
          a.t.key.localeCompare(b.t.key),
      );
  }, [cat, without, startWith]);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const found = rows.filter(({ t }) => {
    const text = `${t.symbol} ${t.product?.name ?? ''} ${chainLabel(t.chain)}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative px-4 pb-3 sm:px-6">
        <Search
          size={16}
          aria-hidden
          className="absolute top-[14px] left-8 text-faint sm:left-10 md:top-3"
        />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Token or chain"
          aria-label="Search tokens"
          autoComplete="off"
          className={`${INPUT} pl-11`}
        />
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-rule">
        {found.slice(0, SHOWN).map(({ t, n }) => (
          <li key={t.key}>
            <button
              type="button"
              onClick={() => onPick(t)}
              className="flex min-h-14 w-full items-center gap-3 border-b border-rule px-4 py-2 text-left transition-colors duration-150 hover:bg-wash sm:px-6"
            >
              <Avatar text={initials(t.symbol)} src={t.logo} tone="soft" size={28} />
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] wrap-anywhere text-ink">{t.symbol}</span>
                <span className="block text-[12px] text-muted">
                  {chainLabel(t.chain)}
                  {t.product?.apy != null ? ` · earns ${pct(t.product.apy)} itself` : ''}
                </span>
              </span>
              <span className="shrink-0 text-right text-[12px] text-muted tabular-nums">
                <span className="block text-[13px] text-ink">
                  {t.usd === null ? 'No price' : price(t.usd)}
                </span>
                {n} {n === 1 ? 'place' : 'places'}
              </span>
            </button>
          </li>
        ))}
        {found.length > SHOWN ? (
          <li className="px-4 py-3 text-[13px] text-muted sm:px-6">
            {found.length - SHOWN} more. Type a name to narrow the list.
          </li>
        ) : null}
        {found.length === 0 ? (
          <li className="px-4 py-6 text-[14px] text-muted sm:px-6">
            No token in our data matches “{q}”.
          </li>
        ) : null}
      </ul>
    </div>
  );
}
