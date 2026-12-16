import { RollNumber } from '@/components/roll-number';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { Suspense } from 'react';
import { PageHeader } from '@/components/page-header';
import { AddressSkeleton } from '@/components/skeletons/address';
import { Card, CardHeader } from '@/components/ui';
import { ExposureGrid } from '@/components/wallet/exposure';
import { PositionsTable, TransfersTable } from '@/components/wallet/positions';
import { asOfLabel } from '@/lib/as-of';
import {
  CATEGORY_LABEL,
  chainLabel,
  date,
  EXPLORER,
  PROVIDER_NAME,
  shortAddress,
  usd,
  utcStamp,
} from '@/lib/format';
import { getWallet, isEvmAddress, type NotChecked } from '@/lib/wallet';
import { exposure } from '@/lib/wallet-exposure';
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
  for (const v of vaults) {
    const own = [v.morpho, v.lagoon, v.euler, v.atoma, v.upshift].flatMap((x) =>
      x ? [{ address: x.address, chainId: x.chainId, role: 'vault' }] : [],
    );
    if (v.onchain)
      own.push({ address: v.onchain.address, chainId: v.onchain.chainId, role: 'share token' });
    if (v.pareto)
      own.push(
        { address: v.pareto.address, chainId: v.pareto.chainId, role: 'vault' },
        { address: v.pareto.token, chainId: v.pareto.chainId, role: 'share token (AA tranche)' },
        { address: v.pareto.strategy, chainId: v.pareto.chainId, role: 'strategy' },
      );
    if (v.wildcat)
      own.push(
        { address: v.wildcat.address, chainId: v.wildcat.chainId, role: 'market and token' },
        { address: v.wildcat.borrower, chainId: v.wildcat.chainId, role: 'borrower' },
      );
    if (v.concrete)
      own.push(
        { address: v.concrete.address, chainId: v.concrete.chainId, role: 'vault and share token' },
        ...v.concrete.strategies.map((s) => ({
          address: s.address,
          chainId: v.concrete!.chainId,
          role: 'strategy',
        })),
      );
    if (v.ember)
      own.push(
        ...v.ember.chains.map((c) => ({
          address: c.address,
          chainId: c.chainId,
          role: 'vault and share token',
        })),
      );
    if (v.nest)
      own.push(
        ...v.nest.chains.map((chainId) => ({
          address: v.nest!.address,
          chainId,
          role: 'share token',
        })),
      );
    for (const x of own)
      if (x.address.toLowerCase() === a)
        out.set(`${v.slug}:${x.role}:${x.chainId}`, {
          slug: v.slug,
          name: v.name,
          role: x.role,
          chainId: x.chainId,
        });
  }
  return [...out.values()];
}

const REASON: Record<NotChecked['reason'], string> = {
  timeout: 'the chain’s public RPC did not answer within 5 seconds',
  'no-rpc': 'we have no public RPC configured for this chain',
  'non-evm': 'not an EVM chain, so a 0x address cannot hold them',
  'call-failed': 'the balance read failed inside the multicall',
  'token-unknown':
    'the contract we hold does not answer as an ERC-20 share token, so the share token address is not on record',
};

const REASON_ORDER: NotChecked['reason'][] = [
  'timeout',
  'call-failed',
  'token-unknown',
  'no-rpc',
  'non-evm',
];

const where = (n: NotChecked) => (n.chainId === null ? '' : ` on ${chainLabel(n.chainId)}`);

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
  const ex = exposure(wallet.positions, {
    category: (c) => CATEGORY_LABEL[c] ?? c,
    chain: chainLabel,
    provider: (p) => PROVIDER_NAME[p] ?? p,
  });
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
              {wallet.totalAsOf ? `. As of ${utcStamp(wallet.totalAsOf)}, the oldest input` : ''}
            </div>
          </div>
          <p className="text-[13px] text-muted">
            Covers products BearingInsider tracks: Midas, Accountable, Avant and Atoma share tokens
            from indexed Transfer events, plus Morpho, Lagoon and Euler vault shares, Upshift, Nest
            Ember, Pareto and Concrete share tokens, Wildcat market tokens, savings tokens (Sky,
            Ethena, Spark, Maple, Fluid, Circle, Centrifuge, Curvance) and Tydro supplied balances
            read from the chain now (balanceOf), on{' '}
            {wallet.checkedChains.length
              ? wallet.checkedChains.map(chainLabel).join(', ')
              : 'no chain this time'}
            . Wallet balances of plain tokens, other protocols and borrow positions are not shown.
            ENS names and Solana addresses are not looked up. This is a read-only view of public
            chain data, not advice.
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
          <div className="border-t border-rule px-4 py-3 text-[13px] sm:px-5 lg:px-7">
            <p className="text-ink">Not checked, so holdings there may be missing:</p>
            <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-muted">
              {REASON_ORDER.map((reason) => {
                const items = wallet.notChecked.filter((n) => n.reason === reason);
                if (!items.length) return null;
                return (
                  <li key={reason}>
                    <span
                      className={
                        reason === 'timeout' || reason === 'call-failed' ? 'text-stale' : 'text-ink'
                      }
                    >
                      {items.map((n) => `${n.what}${where(n)}`).join('; ')}
                    </span>
                    : {REASON[reason]}.
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </Card>

      {ex.total > 0 ? (
        <Card>
          <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
            <CardHeader
              title="Exposure"
              subtitle={`The ${usd(ex.total, { compact: false })} above, grouped six ways. Each list sums to that total; positions without a USD value are left out${ex.unpriced ? ` (${ex.unpriced})` : ''}. Category, unit and curator are the product’s own, as on its page.${wallet.totalAsOf ? ` As of ${asOfLabel(wallet.totalAsOf)}.` : ''}`}
            />
          </div>
          <ExposureGrid exposure={ex} />
        </Card>
      ) : null}

      <Card>
        <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
          <CardHeader
            title="Positions"
            subtitle="Value: indexed tokens = balance × the product’s TVL ÷ circulating tokens; Morpho, Lagoon and Euler = shares × share price in USD; Upshift = share of token supply × the TVL its API states; Nest = shares × Nest’s latest daily share price; Ember = shares × the share price and coin price in its API; Pareto = share of the AA token supply × the vault’s value in USD; Concrete = share of the share token supply × the vault’s TVL in USD where it has a price; Tydro = balance × oracle price. Minted and burned are tokens issued to or destroyed from this address; received and sent or redeemed are transfers with any other address, so balance = minted + received − burned − sent. APY is the product’s 30-day figure where we compute one, else the provider’s, with its method on the badge. Exit is the redemption term the vault list shows, with what it rests on."
          />
        </div>
        {wallet.positions.length > 0 ? (
          <div className="@container">
            <PositionsTable positions={wallet.positions} now={wallet.now} />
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
            subtitle={`${wallet.transferTotal.toLocaleString('en-US')} Transfer events of indexed share tokens (Midas, Accountable, Avant, Atoma) to or from this address, newest first. Transfers of other providers’ products are not indexed.`}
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
