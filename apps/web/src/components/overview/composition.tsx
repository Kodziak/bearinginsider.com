import { MethodLink } from '@/components/method-link';
import { Card } from '@/components/ui';
import type { Universe } from '@/lib/data';
import { TVL_FLOOR_USD } from '@/lib/floor';
import { usd } from '@/lib/format';
import { isProvider } from '@/lib/providers';
import {
  breakdown,
  breakdownParts,
  FLOOR_KEY,
  REST_KEY,
  totals,
  type Dimension,
} from '@/lib/overview';
import { CompositionToggle } from './composition-toggle';

const DIMS: { dim: Exclude<Dimension, 'curators'>; label: string }[] = [
  { dim: 'providers', label: 'Provider' },
  { dim: 'chains', label: 'Chain' },
  { dim: 'categories', label: 'Category' },
];

// Categories are never rolled up: Other and T-bills keep their own rows.

/** Each row opens its provider page, or the vault list for that chain or category (floor off). */
function hrefFor(dim: Dimension, key: string): string | undefined {
  if (key === REST_KEY || key === 'multi') return undefined;
  if (key === FLOOR_KEY) return '/vaults?all=1&sort=tvl&dir=asc';
  if (dim === 'providers') return isProvider(key) ? `/providers/${key}` : undefined;
  if (dim === 'chains') return `/vaults?chain=${encodeURIComponent(key)}`;
  if (dim === 'categories') return `/vaults?category=${encodeURIComponent(key)}`;
  return undefined;
}

export function Composition({ u }: { u: Universe }) {
  const t = totals(u);
  const views = DIMS.map((d) => {
    const b = breakdown(u, d.dim);
    return {
      key: d.dim,
      label: d.label,
      groups: b.groups.length,
      total: { tvl: b.tvl, products: b.products, listed: b.listed },
      parts: breakdownParts(b, d.dim === 'categories' ? Infinity : 6).map((p) => ({
        ...p,
        href: hrefFor(d.dim, p.key),
      })),
    };
  });
  const under = t.products - t.listed;
  return (
    <Card className="flex min-w-0 flex-col p-4 sm:p-5 lg:p-6">
      <CompositionToggle views={views} />
      <p className="mt-4 text-[13px] leading-relaxed text-muted">
        {`Rows add up to Vault TVL, ${usd(t.tvl)}, and to the ${t.listed} listed products plus ${under} under ${usd(TVL_FLOOR_USD)}.`}{' '}
        <MethodLink anchor="principles" inline>
          How this is measured
        </MethodLink>
      </p>
    </Card>
  );
}
