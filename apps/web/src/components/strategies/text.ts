/** How the strategy pages write amounts, rates and box names. Pure. */
import { chainLabel, pct, usd } from '@/lib/format';
import type { Catalog } from '@/lib/strategy/catalog';
import {
  convertTitle,
  outputToken,
  type BoxState,
  type Loan,
  type Result,
} from '@/lib/strategy/engine';
import type { Box, Strategy, Token } from '@/lib/strategy/model';

/** Units of a token: two decimals for thousands, four figures that count for small amounts. */
export function units(v: number): string {
  const a = Math.abs(v);
  if (!Number.isFinite(v)) return '—';
  if (a >= 1e6) return `${(v / 1e6).toLocaleString('en-US', { maximumFractionDigits: 2 })}M`;
  if (a >= 100) return v.toLocaleString('en-US', { maximumFractionDigits: a >= 10_000 ? 0 : 2 });
  return v.toLocaleString('en-US', { maximumSignificantDigits: 4 });
}

/** The same with six figures, for a value whose change is small beside it: 10.0131 WBTC. */
export const unitsFine = (v: number): string =>
  Math.abs(v) >= 1e5 ? units(v) : v.toLocaleString('en-US', { maximumSignificantDigits: 6 });

/** A token price: cents for most, more digits under ten cents, whole dollars in the thousands. */
export const price = (v: number): string =>
  v >= 1000
    ? usd(v, { compact: false })
    : `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: v < 0.1 ? 6 : v < 10 ? 4 : 2 })}`;

/** Small dollar amounts keep their cents, so a month's yield on a small plan is not "$0". */
export const dollars = (v: number): string => {
  const a = Math.abs(v);
  if (a >= 100 || a < 0.005) return usd(v);
  return `${v < 0 ? '−' : ''}$${a.toFixed(2)}`;
};

export const onChain = (t: Token) => `${t.symbol} on ${chainLabel(t.chain)}`;

/** "10,000.5" or "10k" to a number; null for anything else. */
export function parseNumber(text: string): number | null {
  const m = text
    .trim()
    .toLowerCase()
    .replace(/[$%,_\s]/g, '')
    .match(/^(\d*\.?\d+|\d+\.)([kmb]?)$/);
  if (!m) return null;
  const v = Number(m[1]) * { '': 1, k: 1e3, m: 1e6, b: 1e9 }[m[2] as '' | 'k' | 'm' | 'b'];
  return Number.isFinite(v) ? v : null;
}

/** A number as it is put back into a field: no grouping, no rounding the reader did not ask for. */
export const plain = (v: number, digits = 8): string => String(Number(v.toFixed(digits)));

/** What kind of box this is, in a word or two. */
export function kindOf(box: Box, s: Strategy, cat: Catalog): string {
  switch (box.kind) {
    case 'start':
      return 'Start';
    case 'deposit':
      return 'Deposit';
    case 'borrow':
      return 'Borrow';
    case 'loop':
      return 'Loop';
    case 'hold':
      return 'Hold';
    case 'convert': {
      const from = s.arrows.find((a) => a.to === box.id)?.from;
      const src = s.boxes.find((b) => b.id === from);
      return convertTitle(
        src ? outputToken(src, cat, s.arrows, s.boxes) : null,
        cat.tokens.get(box.token) ?? null,
      );
    }
  }
}

export function titleOf(box: Box, st: BoxState | undefined, cat: Catalog): string {
  switch (box.kind) {
    case 'deposit':
      return st?.place?.name ?? box.label;
    case 'loop':
      return st?.loop?.name ?? box.label;
    case 'borrow':
      return st?.token ? `${st.token.symbol} on ${st.pair?.venue}` : box.label;
    case 'hold':
      return st?.token ? st.token.symbol : 'Any token';
    case 'convert':
      return `To ${cat.tokens.get(box.token)?.symbol ?? box.label}`;
    default:
      return st?.token?.symbol ?? box.label;
  }
}

export const chainOf = (box: Box, st: BoxState | undefined, cat: Catalog): number | null =>
  box.kind === 'convert' ? (cat.tokens.get(box.token)?.chain ?? null) : (st?.token?.chain ?? null);

export const logoOf = (st: BoxState | undefined): string | null =>
  st?.place?.logo ?? st?.loop?.logo ?? st?.token?.logo ?? null;

/** Where a loan can be liquidated, as a sentence. */
export function liquidationText(l: Loan): string {
  if (l.buffer <= 0) return `Over the liquidation threshold (${pct(l.liqLtv, 1)}) at these prices`;
  if (l.liqCollateralPrice === null || l.liqLoanPrice === null)
    return `If the collateral falls ${pct(l.buffer, 1)} against ${l.loan}`;
  const fall = `${l.collateral} at ${price(l.liqCollateralPrice)} (${pct(l.buffer, 1)} lower)`;
  // A dollar loan is watched by the collateral's price; a volatile one also by its own.
  return l.loanFamily === 'USD' ? fall : `${fall}, or ${l.loan} at ${price(l.liqLoanPrice)}`;
}

/** Longest first. The labels are the ones places state; a number of days beats a word. */
export function exitRank(label: string): number {
  const m = label.match(/(\d+)\s*(day|hour|min)/i);
  if (m) return Number(m[1]) * ({ day: 1, hour: 1 / 24, min: 1 / 1440 }[m[2]!.toLowerCase()] ?? 1);
  if (/fixed term/i.test(label)) return 10_000;
  if (/open-ended/i.test(label)) return 1_000;
  if (/monthly/i.test(label)) return 31;
  if (/weekly/i.test(label)) return 7;
  if (/daily/i.test(label)) return 1;
  if (/liquidity/i.test(label)) return 0.01;
  return 0;
}

/** The exit that takes longest among the places that state one, and how many state none. */
export function longestExit(r: Result): { text: string; unknown: number } {
  const stated = r.exits.filter((e) => e.label !== 'Not stated');
  const unknown = r.exits.length - stated.length;
  const longest = stated.toSorted((a, b) => exitRank(b.label) - exitRank(a.label))[0];
  return {
    text: longest?.label ?? (unknown ? 'Not stated' : 'Nothing deposited'),
    unknown: longest ? unknown : 0,
  };
}

/** The one rate of a box: interest for a loan, the net rate at its leverage for a loop. */
export function rateOf(st: BoxState): number | null {
  if (st.box.kind === 'borrow') return st.borrowApy;
  if (st.box.kind === 'loop')
    return st.leverage * (st.apy ?? 0) - (st.leverage - 1) * (st.borrowApy ?? 0);
  return st.apy;
}
