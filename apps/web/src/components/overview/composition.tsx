import { MethodNote } from '@/components/method-note';
import { Card } from '@/components/ui';
import type { Universe } from '@/lib/data';
import { usd } from '@/lib/format';
import { isProvider } from '@/lib/providers';
import { groupsBy, slices, totals, trackedTvl, type Dimension } from '@/lib/overview';
import { CompositionToggle } from './composition-toggle';

const DIMS: { dim: Dimension; label: string }[] = [
  { dim: 'providers', label: 'Provider' },
  { dim: 'chains', label: 'Chain' },
  { dim: 'categories', label: 'Category' },
];

/** Each row opens its provider page, or the vault list for that chain or category (floor off). */
function hrefFor(dim: Dimension, key: string): string | undefined {
  if (key === '__rest' || key === 'multi') return undefined;
  if (dim === 'providers') return isProvider(key) ? `/providers/${key}` : undefined;
  if (dim === 'chains') return `/vaults?chain=${encodeURIComponent(key)}&all=1`;
  if (dim === 'categories') return `/vaults?category=${encodeURIComponent(key)}&all=1`;
  return undefined;
}

export function Composition({ u }: { u: Universe }) {
  const t = totals(u);
  const tydro = trackedTvl(u).tydro;
  const multi = u.vaults.filter((v) => v.chains.length > 1 && v.tvlUsd !== null).length;
  const views = DIMS.map((d) => ({
    key: d.dim,
    label: d.label,
    parts: slices(groupsBy(u, d.dim, { lending: false }), 5).map((p) => ({
      ...p,
      href: hrefFor(d.dim, p.key),
    })),
  }));
  return (
    <Card className="flex min-w-0 flex-col p-4 sm:p-5 lg:p-6">
      <CompositionToggle views={views} />
      <MethodNote
        summary="Same total as vault TVL, lending markets not included."
        title="Measured TVL by provider, chain or category"
        items={[
          {
            label: 'Included',
            text: 'Measured TVL of vaults and tokenized products, the same total as Vault TVL.',
          },
          ...(tydro > 0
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
                  text: `${t.unmeasured} products without a TVL yet are left out, not counted as zero.`,
                },
              ]
            : []),
          ...(multi
            ? [
                {
                  label: 'Multi-chain',
                  text: `The ${multi} products deployed on several chains report one TVL figure, so they sit in a multi-chain bucket.`,
                },
              ]
            : []),
        ]}
      />
    </Card>
  );
}
