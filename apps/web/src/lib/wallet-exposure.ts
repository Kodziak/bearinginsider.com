/**
 * Exposure of one address across the products it holds: the priced positions grouped by category,
 * unit, chain, provider, curator and, where the data breaks a product down, what it holds. Pure,
 * so the page and the tests share it. Every breakdown is built from the same position values, so
 * each one sums to the same total; unpriced positions are counted apart and never enter a sum.
 */

export interface ExposureInput {
  key: string;
  usd: number | null;
  category: string;
  denomination: string;
  chainId: number;
  provider: string;
  /** Null when the product names no curator or manager. */
  curator: string | null;
  /** Product name, for the look-through rows of products that are not broken down. */
  name: string;
  href: string;
  /**
   * What the product holds, as fractions of its assets (0..1). Empty when the data does not break
   * the product down. Fractions may sum to less than 1: the rest stays with the product itself.
   */
  underlying: { key: string; label: string; href: string | null; fraction: number }[];
}

export interface ExposureRow {
  key: string;
  label: string;
  href: string | null;
  usd: number;
  /** Of the priced total, 0..1. */
  share: number;
}

export type ExposureDimension =
  'category' | 'denomination' | 'chain' | 'provider' | 'curator' | 'underlying';

export interface Exposure {
  total: number;
  unpriced: number;
  by: Record<ExposureDimension, ExposureRow[]>;
}

/** Look-through key of a whole product, by its page link. */
export const productKey = (href: string) => `product:${href}`;

export const NO_CURATOR = 'No curator named';
/** Look-through remainder of a product broken down only in part. */
export const REST_LABEL = (name: string) => `${name}: rest of its assets, not broken down`;

function group(
  items: { key: string; label: string; href: string | null; usd: number }[],
  total: number,
): ExposureRow[] {
  const map = new Map<string, ExposureRow>();
  for (const it of items) {
    const row = map.get(it.key) ?? {
      key: it.key,
      label: it.label,
      href: it.href,
      usd: 0,
      share: 0,
    };
    row.usd += it.usd;
    map.set(it.key, row);
  }
  return [...map.values()]
    .filter((r) => r.usd > 0)
    .map((r) => ({ ...r, share: total > 0 ? r.usd / total : 0 }))
    .toSorted((a, b) => b.usd - a.usd || a.label.localeCompare(b.label));
}

/** Look-through rows of one position: its listed parts, then whatever the parts leave. */
export function lookThrough(p: ExposureInput & { usd: number }) {
  const parts = p.underlying.filter((u) => u.fraction > 0);
  const used = parts.reduce((s, u) => s + u.fraction, 0);
  const scale = used > 1 ? 1 / used : 1;
  const rows = parts.map((u) => ({
    key: u.key,
    label: u.label,
    href: u.href,
    usd: p.usd * u.fraction * scale,
  }));
  const rest = p.usd - rows.reduce((s, r) => s + r.usd, 0);
  if (rest > 1e-9)
    rows.push({
      // A product held directly shares its key with the same product held through another one.
      key: parts.length ? `rest:${p.href}` : productKey(p.href),
      label: parts.length ? REST_LABEL(p.name) : p.name,
      href: p.href,
      usd: rest,
    });
  return rows;
}

export function exposure(
  positions: ExposureInput[],
  labels: {
    category: (c: string) => string;
    chain: (id: number) => string;
    provider: (p: string) => string;
  },
): Exposure {
  const priced = positions.filter(
    (p): p is ExposureInput & { usd: number } => p.usd !== null && p.usd > 0,
  );
  const total = priced.reduce((s, p) => s + p.usd, 0);
  const by = (
    f: (p: (typeof priced)[number]) => { key: string; label: string; href: string | null },
  ) =>
    group(
      priced.map((p) => ({ ...f(p), usd: p.usd })),
      total,
    );
  return {
    total,
    unpriced: positions.filter((p) => p.usd === null).length,
    by: {
      category: by((p) => ({ key: p.category, label: labels.category(p.category), href: null })),
      denomination: by((p) => ({
        key: p.denomination,
        label: p.denomination === 'OTHER' ? 'Other' : p.denomination,
        href: null,
      })),
      chain: by((p) => ({ key: String(p.chainId), label: labels.chain(p.chainId), href: null })),
      provider: by((p) => ({
        key: p.provider,
        label: labels.provider(p.provider),
        href: `/providers/${p.provider}`,
      })),
      curator: by((p) => ({
        key: p.curator ?? '',
        label: p.curator ?? NO_CURATOR,
        href: null,
      })),
      underlying: group(priced.flatMap(lookThrough), total),
    },
  };
}
