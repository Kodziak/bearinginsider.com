import { MethodNote } from '@/components/method-note';
import { Card } from '@/components/ui';
import type { Universe } from '@/lib/data';
import { TVL_FLOOR_USD } from '@/lib/floor';
import { chainLabel, usd } from '@/lib/format';
import { isProvider } from '@/lib/providers';
import {
  breakdown,
  breakdownParts,
  FLOOR_KEY,
  REST_KEY,
  totals,
  lendingSupply,
  trackedTvl,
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

export function Composition({
  u,
  compound = null,
  curvance = null,
}: {
  u: Universe;
  compound?: Parameters<typeof lendingSupply>[1];
  curvance?: Parameters<typeof lendingSupply>[2];
}) {
  const t = totals(u);
  const tydro = trackedTvl(u).tydro;
  const lending = lendingSupply(u, compound, curvance);
  // Compound v3 is one part per chain: a name that repeats says which chain it is.
  const partName = (p: (typeof lending.parts)[number]) =>
    lending.parts.filter((q) => q.name === p.name).length > 1
      ? `${p.name} on ${chainLabel(p.chainId)}`
      : p.name;
  const multi = u.vaults.filter(
    (v) => v.chains.length > 1 && v.tvlUsd !== null && v.tvlUsd >= TVL_FLOOR_USD,
  ).length;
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
      <MethodNote
        summary={`Rows add up to Vault TVL, ${usd(t.tvl)}, and to the ${t.listed} listed products plus ${under} under ${usd(TVL_FLOOR_USD)}.`}
        title="Measured TVL by provider, chain or category"
        items={[
          {
            label: 'Included',
            text: `Measured TVL of vaults and tokenized products, the same total as Vault TVL. Each row counts listed products (${t.listed}: a measured TVL of ${usd(TVL_FLOOR_USD)} or more, or no TVL yet); the last row holds the ${under} products under ${usd(TVL_FLOOR_USD)}, which are not listed but are in the total.`,
          },
          {
            label: 'Providers',
            text: `A provider is one with at least one listed product. Tydro is not one: it runs a lending market, not products.`,
          },
          ...(lending.parts.some((p) => p.name !== 'Tydro')
            ? [
                {
                  label: 'Lending',
                  text: `The ${usd(lending.total)} supplied to the lending markets we read (${lending.parts.map((p) => `${partName(p)} ${usd(p.suppliedUsd)}`).join(', ')}) is not included: it is lending supply, not a product.`,
                },
              ]
            : tydro > 0
              ? [
                  {
                    label: 'Lending',
                    text: `The ${usd(tydro)} supplied to the Tydro lending market is not included: it is lending supply, not a product.`,
                  },
                ]
              : []),
          ...(t.unmeasured
            ? [
                {
                  label: 'Not measured',
                  text: `${t.unmeasured} listed ${t.unmeasured === 1 ? 'product has' : 'products have'} no TVL yet: counted in its row, adding nothing to its TVL.`,
                },
              ]
            : []),
          ...(multi
            ? [
                {
                  label: 'Multi-chain',
                  text: `The ${multi} listed products deployed on several chains report one TVL figure, so they sit in a multi-chain row.`,
                },
              ]
            : []),
        ]}
      />
    </Card>
  );
}
