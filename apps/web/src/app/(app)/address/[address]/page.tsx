import { RollNumber } from '@/components/roll-number';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { Suspense } from 'react';
import { PageHeader } from '@/components/page-header';
import { AddressSkeleton } from '@/components/skeletons/address';
import { Card, CardHeader } from '@/components/ui';
import { PositionsTable, TransfersTable } from '@/components/wallet/positions';
import { chainLabel, date, EXPLORER, shortAddress, usd } from '@/lib/format';
import { getWallet, isEvmAddress } from '@/lib/wallet';
import { PRODUCTS } from '@bearing/registry';
import { getUniverse, type VaultSummary } from '@/lib/data';

/** Tracked products that name this address as one of their contracts, with the contract's role. */
function contractOf(address: string, vaults: VaultSummary[]) {
  const a = address.toLowerCase();
  const listed = new Map(vaults.map((v) => [v.slug, v]));
  const out = new Map<string, { slug: string; name: string; role: string; chainId: number }>();
  for (const p of PRODUCTS) {
    const v = listed.get(p.slug);
    if (!v) continue;
    for (const d of p.deployments)
      for (const c of d.contracts)
        if (c.address.toLowerCase() === a)
          out.set(`${p.slug}:${c.role}:${d.chainId}`, {
            slug: p.slug,
            name: v.name,
            role: (c.role.split('.')[1] ?? c.role).replaceAll('_', ' '),
            chainId: d.chainId,
          });
  }
  for (const v of vaults)
    for (const x of [v.morpho, v.lagoon, v.euler])
      if (x && x.address.toLowerCase() === a)
        out.set(`${v.slug}:vault:${x.chainId}`, {
          slug: v.slug,
          name: v.name,
          role: 'vault',
          chainId: x.chainId,
        });
  return [...out.values()];
}

export async function generateMetadata({
  params,
}: PageProps<'/address/[address]'>): Promise<Metadata> {
  const { address } = await params;
  return {
    title: isEvmAddress(address) ? `Holdings of ${shortAddress(address)}` : 'Address not found',
    robots: { index: false, follow: false },
  };
}

export default async function AddressPage({
  params,
  searchParams,
}: PageProps<'/address/[address]'>) {
  // Validate before streaming so a bad address is a real 404, not a 200 with a not-found body.
  if (!isEvmAddress((await params).address)) notFound();
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <Suspense fallback={<AddressSkeleton />}>
        <Wallet params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Wallet({
  params,
  searchParams,
}: {
  params: Promise<{ address: string }>;
  searchParams: PageProps<'/address/[address]'>['searchParams'];
}) {
  const { address: raw } = await params;
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const page = Math.max(1, Math.min(10_000, Math.floor(Number(one(sp.page))) || 1));
  const [wallet, universe] = await Promise.all([
    getWallet(raw, { product: one(sp.product) ?? null, page }),
    getUniverse(),
  ]);
  if (!wallet) notFound();
  const { address } = wallet;
  const contracts = contractOf(address, universe.vaults);
  // Explorers for every chain the address shows up on here, Ethereum when it holds nothing tracked.
  const seen = [
    ...new Set([
      ...wallet.positions.map((x) => x.chainId),
      ...wallet.history.map((x) => x.chainId),
    ]),
  ];
  const explorers = (seen.length ? seen : [1]).filter((id) => EXPLORER[id]);
  const heads = Object.entries(wallet.heads);
  const href = (product: string | null, p: number) => {
    const q = new URLSearchParams();
    if (product) q.set('product', product);
    if (p > 1) q.set('page', String(p));
    const s = q.toString();
    return `/address/${address}${s ? `?${s}` : ''}`;
  };
  const chip = (active: boolean) =>
    `inline-flex min-h-11 items-center rounded-full border px-4 text-[13px] sm:min-h-8 ${
      active ? 'border-ink bg-ink text-surface' : 'border-rule text-muted hover:text-ink'
    }`;

  return (
    <>
      <PageHeader
        title="Address holdings"
        exports={false}
        subtitle={
          <span className="flex flex-wrap items-center gap-x-3">
            <span className="font-mono text-[15px] break-all">{address}</span>
            {explorers.map((id) => (
              <a
                key={id}
                href={`${EXPLORER[id]}${address}`}
                target="_blank"
                rel="noreferrer"
                className="text-[13px] text-accent hover:underline"
              >
                {chainLabel(id)} explorer
              </a>
            ))}
          </span>
        }
      />

      <Card>
        <div className="flex flex-wrap items-end justify-between gap-6 px-4 py-5 sm:px-5 lg:px-7 lg:py-6">
          <div>
            <div className="text-[13px] text-muted">Total value in tracked products</div>
            <div className="mt-1 text-[28px] font-medium tracking-[-0.03em] text-ink tabular-nums sm:text-[36px]">
              <RollNumber value={usd(wallet.totalUsd, { compact: false })} delay={0} />
            </div>
            <div className="mt-1 text-[13px] text-faint">
              {wallet.positions.length} position{wallet.positions.length === 1 ? '' : 's'}
              {wallet.unpriced > 0
                ? `, ${wallet.unpriced} without a USD value (not in the total)`
                : ''}
            </div>
          </div>
          <p className="text-[13px] text-muted">
            Covers products BearingInsider indexes: Midas, Accountable, Avant and Atoma share tokens
            from on-chain Transfer events, plus Morpho, Lagoon and Euler vault shares and Tydro
            supplied balances read from the chain now (balanceOf). Other holdings are not shown.
            This is a read-only view of public chain data, not advice.
          </p>
        </div>
        {contracts.length > 0 ? (
          <p className="border-t border-rule px-4 py-3 text-[13px] text-muted sm:px-5 lg:px-7">
            This address is a contract of a tracked product:{' '}
            {contracts.map((c, i) => (
              <span key={`${c.slug}:${c.role}:${c.chainId}`}>
                {i > 0 ? '; ' : ''}
                <Link href={`/vaults/${c.slug}`} className="text-ink hover:underline">
                  {c.name}
                </Link>{' '}
                {c.role} on {chainLabel(c.chainId)}
              </span>
            ))}
            .
          </p>
        ) : null}
        {wallet.notChecked.length > 0 ? (
          <p className="border-t border-rule px-4 py-3 text-[13px] text-stale sm:px-5 lg:px-7">
            Not checked:{' '}
            {wallet.notChecked.map((n) => `${n.what} on ${chainLabel(n.chainId)}`).join('; ')}. The
            chain did not answer in time, so holdings there may be missing.
          </p>
        ) : null}
      </Card>

      <Card>
        <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
          <CardHeader
            title="Positions"
            subtitle="Value = balance × the product’s USD per token (TVL ÷ circulating tokens), or price × share price for Morpho and Tydro. Minted and burned are tokens issued to or destroyed from this address; received and sent or redeemed are transfers with any other address, so balance = minted + received − burned − sent. A redemption that moves shares to the issuer instead of burning them shows as sent. Net APY is the product’s own figure (hover for its measure)."
          />
        </div>
        {wallet.positions.length > 0 ? (
          <div className="@container">
            <PositionsTable positions={wallet.positions} />
          </div>
        ) : (
          <p className="border-t border-rule px-4 py-8 text-[14px] text-muted sm:px-5 lg:px-7">
            No balance in the products BearingInsider tracks. This page reads any address, wallet or
            contract, and shows holdings only: it does not say what the address is. A token, oracle
            or factory contract usually holds none of these products. The tracked products are
            listed in{' '}
            <Link href="/vaults" className="text-ink underline decoration-s3 underline-offset-2">
              Vaults
            </Link>
            .
          </p>
        )}
      </Card>

      <Card>
        <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
          <CardHeader
            title="Recent transfers"
            subtitle={`${wallet.transferTotal.toLocaleString('en-US')} Transfer events of tracked share tokens to or from this address, newest first. Morpho, Lagoon, Euler and Tydro transfers are not indexed.`}
          />
        </div>
        {wallet.touched.length > 1 || wallet.product ? (
          <div className="flex flex-wrap gap-2 px-4 pb-4 sm:px-5 lg:px-7">
            <Link href={href(null, 1)} className={chip(!wallet.product)}>
              All products
            </Link>
            {wallet.touched.map((t) => (
              <Link key={t.slug} href={href(t.slug, 1)} className={chip(wallet.product === t.slug)}>
                {t.name} ({t.count})
              </Link>
            ))}
          </div>
        ) : null}
        {wallet.history.length > 0 ? (
          <div className="@container">
            <TransfersTable transfers={wallet.history} />
          </div>
        ) : (
          <p className="border-t border-rule px-4 py-8 text-[14px] text-muted sm:px-5 lg:px-7">
            No transfers of indexed tokens.
          </p>
        )}
        {wallet.pages > 1 ? (
          <nav
            aria-label="Transfer pages"
            className="flex items-center justify-between gap-3 border-t border-rule px-4 py-3 text-[14px] sm:px-5 lg:px-7"
          >
            {wallet.page > 1 ? (
              <Link
                href={href(wallet.product, wallet.page - 1)}
                className="inline-flex min-h-11 items-center text-accent hover:underline"
              >
                ← Newer
              </Link>
            ) : (
              <span />
            )}
            <span className="text-muted tabular-nums">
              Page {wallet.page} of {wallet.pages}
            </span>
            {wallet.page < wallet.pages ? (
              <Link
                href={href(wallet.product, wallet.page + 1)}
                className="inline-flex min-h-11 items-center text-accent hover:underline"
              >
                Older →
              </Link>
            ) : (
              <span />
            )}
          </nav>
        ) : null}
      </Card>

      <p className="text-[12px] text-faint tabular-nums">
        Indexer finalized heads:{' '}
        {heads.length
          ? heads
              .map(
                ([id, h]) =>
                  `${chainLabel(Number(id))} block ${h.finalized.toLocaleString('en-US')} (${date(h.at)})`,
              )
              .join(' · ')
          : 'unknown'}
        . On-chain reads are at the latest block when the page loads.
      </p>
    </>
  );
}
