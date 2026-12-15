/** Ranges of the compare charts, in days, and how they are read from the URL. */
export const RANGES = { '30D': 30, '90D': 90, '1Y': 365, All: Infinity } as const;
export type Range = keyof typeof RANGES;
export const DEFAULT_RANGE: Range = '90D';
export type Align = 'common' | 'own';

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.toLowerCase();

/** A range from a URL value ("1y", "all"), or null when it names none. */
export function readRange(v: string | string[] | undefined): Range | null {
  const s = first(v);
  return (Object.keys(RANGES) as Range[]).find((r) => r.toLowerCase() === s) ?? null;
}

/** The chart start from a URL value, or null when it names none. */
export function readAlign(v: string | string[] | undefined): Align | null {
  const s = first(v);
  return s === 'own' || s === 'common' ? s : null;
}

/** URL keys of the comparison's view, kept when the selection changes. */
export const VIEW_PARAMS = ['range', 'apyRange', 'start'] as const;
