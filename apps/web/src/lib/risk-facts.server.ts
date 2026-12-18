import 'server-only';
import { CURATED_INCIDENTS, curatedIncidentsForProduct, type AdminFacts } from '@bearing/core';
import { AUDITS_CHECKED_AT, PRODUCTS, PROVIDER_AUDITS, type Provider } from '@bearing/registry';
import { contractFacts, sources } from '@bearing/db';
import { and, inArray, isNotNull, sql } from 'drizzle-orm';
import type { Universe, VaultSummary } from './data';
import { getDb } from './db';
import type { TermsBySlug } from './filters';
import { PROVIDER_NAME } from './format';
import { memoized } from './request-memo';
import {
  HOLDER_PROVIDERS,
  riskFactsOf,
  type FactRowLike,
  type RiskBySlug,
  type RiskFacts,
  type RiskInput,
} from './risk-facts';

const ZERO = '0x0000000000000000000000000000000000000000';
const HOLDER_ROLE: Record<string, string> = {
  midas: 'midas.token',
  accountable: 'accountable.shares',
  avant: 'avant.shares',
  atoma: 'atoma.shares',
};

/**
 * Oldest verifiedAt of the curated incident record: the count rests on every entry, so it is as
 * fresh as the oldest check.
 */
const INCIDENTS_CHECKED_AT = CURATED_INCIDENTS.map((i) => i.verifiedAt).toSorted()[0] ?? '';

type Holders = Map<string, { count: number; top10Share: number }>;

/**
 * Holders and top-10 share of every indexed share token, in one query: the same sums as the vault
 * page (lib/vault.ts, balances per holder summed over the product's tokens on every chain).
 */
async function loadHolders(): Promise<Holders> {
  const pairs = PRODUCTS.flatMap((p) => {
    const role = HOLDER_ROLE[p.provider];
    return role
      ? p.deployments.flatMap((d) =>
          d.contracts
            .filter((c) => c.role === role)
            .map((c) => [c.address.toLowerCase(), p.slug] as const),
        )
      : [];
  }).filter(([a, s]) => /^0x[0-9a-f]{40}$/.test(a) && /^[a-z0-9-]+$/.test(s));
  if (pairs.length === 0) return new Map();
  const values = sql.raw(pairs.map(([a, s]) => `('${a}','${s}')`).join(','));
  const rows = (await getDb().execute(sql`
    with t(address, slug) as (values ${values}),
    moves as (
      select t.slug, lower(l.args->>'to') as holder, (l.args->>'value')::numeric as amount
        from raw_logs l join t on l.address = t.address where l.event = 'Transfer'
      union all
      select t.slug, lower(l.args->>'from'), -(l.args->>'value')::numeric
        from raw_logs l join t on l.address = t.address where l.event = 'Transfer'
    ),
    bal as (
      select slug, holder, sum(amount) as b from moves where holder <> ${ZERO}
      group by slug, holder having sum(amount) > 0
    ),
    ranked as (select slug, b, row_number() over (partition by slug order by b desc) as rn from bal)
    select slug, count(*)::int as n, (sum(b) filter (where rn <= 10) / sum(b))::float8 as top10
    from ranked group by slug`)) as unknown as { slug: string; n: number; top10: number }[];
  return new Map(
    rows
      .filter((r) => Number.isFinite(r.top10))
      .map((r) => [r.slug, { count: Number(r.n), top10Share: Number(r.top10) }]),
  );
}

/** Vault, token and feed rows by product, and every admin row, in one query. */
async function loadFacts(): Promise<{
  byProduct: Map<string, FactRowLike[]>;
  admins: Map<string, FactRowLike<AdminFacts>>;
}> {
  const rows = await getDb()
    .select({
      chainId: contractFacts.chainId,
      address: contractFacts.address,
      facts: contractFacts.facts,
      blockNumber: contractFacts.blockNumber,
      checkedAt: contractFacts.checkedAt,
      productSlug: contractFacts.productSlug,
      kind: contractFacts.kind,
    })
    .from(contractFacts)
    .where(inArray(contractFacts.kind, ['vault', 'token', 'feed', 'admin']));
  const byProduct = new Map<string, FactRowLike[]>();
  const admins = new Map<string, FactRowLike<AdminFacts>>();
  for (const r of rows) {
    const row: FactRowLike = {
      chainId: r.chainId,
      address: r.address.toLowerCase(),
      facts: r.facts as unknown as FactRowLike['facts'],
      blockNumber: Number(r.blockNumber),
      checkedAt: new Date(r.checkedAt).toISOString(),
    };
    if (r.kind === 'admin')
      admins.set(`${row.chainId}:${row.address}`, row as FactRowLike<AdminFacts>);
    else if (r.productSlug) {
      const list = byProduct.get(r.productSlug) ?? [];
      list.push(row);
      byProduct.set(r.productSlug, list);
    }
  }
  return { byProduct, admins };
}

/** Indexer progress of Avant and Atoma contracts (their summaries always read as complete). */
async function loadSyncedTo(): Promise<Map<string, { startBlock: number; syncedTo: number }>> {
  const rows = await getDb()
    .select({
      chainId: sources.chainId,
      address: sources.address,
      startBlock: sources.startBlock,
      syncedTo: sources.syncedTo,
    })
    .from(sources)
    .where(
      and(
        isNotNull(sources.productSlug),
        sql`split_part(${sources.productSlug}, '-', 1) in ('avant', 'atoma')`,
      ),
    );
  return new Map(
    rows.map((r) => [
      `${r.chainId}:${r.address.toLowerCase()}`,
      { startBlock: Number(r.startBlock), syncedTo: Number(r.syncedTo) },
    ]),
  );
}

type Loaded = {
  facts: Awaited<ReturnType<typeof loadFacts>>;
  synced: Awaited<ReturnType<typeof loadSyncedTo>>;
  /** Null: not loaded for this view, or the read failed. Every holders fact then says so. */
  holders: Holders | null;
};

/** Contract facts and indexer progress: two light queries, kept ten minutes. A failure is not kept. */
function loadBase(): Promise<Omit<Loaded, 'holders'>> {
  return memoized(
    'risk-facts',
    async () => {
      const [facts, synced] = await Promise.all([loadFacts(), loadSyncedTo()]);
      return { facts, synced };
    },
    10 * 60_000,
    60 * 60_000,
    { shared: true },
  );
}

/**
 * Holders of every indexed share token. The query takes over a second and holders change slowly,
 * so it is kept ten minutes and refreshed after the response. A failed read resolves to null (and
 * is not kept), so the facts say the read failed instead of reading as no holders.
 */
function loadHoldersMemo(): Promise<Holders | null> {
  return memoized('risk-holders', loadHolders, 10 * 60_000, 60 * 60_000, { shared: true }).catch(
    () => null,
  );
}

async function loadAll(withHolders: boolean): Promise<Loaded> {
  const [base, holders] = await Promise.all([
    loadBase(),
    withHolders ? loadHoldersMemo() : Promise.resolve(null),
  ]);
  return { ...base, holders };
}

/** Mirrors lib/vault.ts: holders are shown only once the share token's history is complete. */
function holdersIndexed(v: VaultSummary, u: Universe, synced: Loaded['synced']): boolean {
  if (!HOLDER_PROVIDERS.has(v.provider)) return false;
  if (v.provider !== 'avant' && v.provider !== 'atoma') return v.coverage.complete;
  const product = PRODUCTS.find((p) => p.slug === v.slug);
  const contracts = product?.deployments.flatMap((d) =>
    d.contracts.map((c) => ({ chainId: d.chainId, address: c.address.toLowerCase() })),
  );
  if (!contracts?.length) return false;
  return contracts.every((c) => {
    const s = synced.get(`${c.chainId}:${c.address}`);
    const h = u.heads[c.chainId]?.finalized;
    if (!s || !h) return false;
    return (s.syncedTo - s.startBlock + 1) / Math.max(1, h - s.startBlock + 1) >= 0.9999;
  });
}

/** How a savings token is priced, from its reviewed config. */
function onchainPrice(o: NonNullable<VaultSummary['onchain']>): RiskInput['reviewedPrice'] {
  const p = o.product;
  if (p.price.kind === 'oracle')
    return {
      kind: 'nav-feed',
      text: `${p.price.description} oracle`,
      detail: `The issuer posts the price in an on-chain oracle (${p.price.oracle}); we read its latest round.`,
      source: 'Price oracle, on-chain',
    };
  if (p.price.kind === 'centrifuge-vault')
    return {
      kind: 'nav-feed',
      text: 'Fund price posted on-chain',
      detail:
        'Centrifuge posts the share price on-chain after each fund valuation; we read it through the vault’s convertToAssets.',
      source: 'Centrifuge vault, on-chain',
    };
  return {
    kind: 'erc4626',
    text: 'Vault contract (ERC-4626)',
    detail:
      'The share price is the vault contract’s own ERC-4626 conversion (convertToAssets), read on-chain.',
    source: 'Contract reads on-chain',
  };
}

/** How an Upshift vault read on-chain is priced, by contract family. */
function upshiftPrice(
  o: NonNullable<NonNullable<VaultSummary['upshift']>['onchain']>,
): RiskInput['reviewedPrice'] {
  return o.family === 'tokenized-vault'
    ? {
        kind: 'operator-nav',
        text: 'NAV reported by the operator',
        detail:
          'The share price is the vault’s total assets over its share supply. Total assets is a value the operator reports to the contract, less fees owed. We read it on-chain.',
        source: 'Vault contract, on-chain',
      }
    : {
        kind: 'onchain-reads',
        text: 'Set by the pool contract',
        detail:
          'The share price is convertToAssets on the pool contract: its total assets divided by the share supply. We read it on-chain.',
        source: 'Vault contract, on-chain',
      };
}

function build(
  v: VaultSummary,
  u: Universe,
  terms: TermsBySlug | null,
  l: Loaded,
  live?: { count: number; top10Share: number } | null,
): RiskFacts {
  const product = PRODUCTS.find((p) => p.slug === v.slug);
  return riskFactsOf({
    slug: v.slug,
    provider: v.provider,
    providerName: PROVIDER_NAME[v.provider] ?? v.provider,
    asOf: v.asOf ?? null,
    holdersIndexed: holdersIndexed(v, u, l.synced),
    contracts: l.facts.byProduct.get(v.slug) ?? [],
    admins: l.facts.admins,
    priceStorage: !!product?.deployments.some((d) =>
      d.contracts.some((c) => c.role === 'avant.price_storage'),
    ),
    sharePriceOnchain: v.morpho
      ? !!v.morpho.onchainAt
      : !!(v.houseApy && (v.euler || v.accountable || v.upshift)),
    reviewedPrice: v.onchain
      ? onchainPrice(v.onchain)
      : v.pareto
        ? {
            kind: 'onchain-reads',
            text: 'Set by the vault contract at epoch stops',
            detail:
              'The share price is tranchePrice of the AA token on the vault contract: the value of the vault divided by the AA supply, saved when the vault accounts (a deposit, a request or an epoch stop). We read it on-chain.',
            source: 'Vault contract, on-chain',
          }
        : v.wildcat
          ? {
              kind: 'onchain-reads',
              text: 'Set by the market contract',
              detail:
                'The share price is the market’s scale factor. The contract raises it by the rate the borrower set, whether or not the borrower has paid the interest in. We read it on-chain.',
              source: 'Market contract, on-chain',
            }
          : v.lagoon?.onchain
            ? {
                kind: 'onchain-reads',
                text: 'Set at settlement from the proposed valuation',
                detail:
                  'The share price is convertToAssets on the vault: total assets divided by the share supply. Total assets moves only at settlement, when the Safe accepts the valuation the valuation manager proposed, after fees. We read it on-chain.',
                source: 'Vault contract, on-chain',
              }
            : v.royco
              ? {
                  kind: 'onchain-reads',
                  text: 'Follows the Bedrock price through the market’s oracle',
                  detail:
                    'The share price is convertToAssets on the tranche: its NAV in USDC per tranche token. The NAV is the market’s Bedrock shares valued at its oracle, which reads the Bedrock vault’s share price, split between Senior and Junior by the market’s coverage and yield-share rules. We read it on-chain.',
                  source: 'Tranche contract, on-chain',
                }
              : v.concrete
                ? {
                    kind: 'onchain-reads',
                    text: 'Follows value reported for the strategies',
                    detail:
                      'The share price is convertToAssets on the vault: total assets divided by the share supply. Total assets is the cached amount plus what each strategy reports through off-chain accounting, which moves in steps no larger than the threshold the strategy sets and stops (the read reverts) when its validity period passes. We read it on-chain.',
                    source: 'Vault contract, on-chain',
                  }
                : v.nest?.onchain
                  ? {
                      kind: 'operator-nav',
                      text: 'Rate posted to the accountant',
                      detail: `The share price is the rate in the vault’s accountant on Plume (${v.nest.onchain.family === 'hub' ? 'NestHubAccountant' : 'Veda AccountantWithRateProviders'}). Nest’s updater posts it, and the contract limits how far one update may move it. We read it and its update events on-chain.`,
                      source: 'Accountant contract on Plume, on-chain',
                    }
                  : v.upshift?.onchain
                    ? upshiftPrice(v.upshift.onchain)
                    : v.ember && v.fieldSources?.price === 'on-chain'
                      ? {
                          kind: 'operator-nav',
                          text: 'Rate set by the vault’s operator',
                          detail:
                            'The share price is set by the operator writing a rate (shares per deposit coin) to the vault contract; one share is 1e18 ÷ rate. We read it on-chain.',
                          source: 'Vault contract, on-chain',
                        }
                      : undefined,
    holders: live !== undefined ? live : (l.holders?.get(v.slug) ?? null),
    holdersFailed: live === undefined && l.holders === null,
    terms: terms?.[v.slug] ?? null,
    audits: PROVIDER_AUDITS[v.provider as Provider] ?? null,
    auditsCheckedAt: AUDITS_CHECKED_AT,
    incidents: curatedIncidentsForProduct(v.slug),
    incidentsCheckedAt: INCIDENTS_CHECKED_AT,
  });
}

/** Risk facts of every product in the universe: three queries in all, however many products. */
export async function getRiskFacts(
  u: Universe,
  /** May be the pending getTerms() call, so both loads run at once. */
  termsIn: TermsBySlug | null | Promise<TermsBySlug | null>,
  /**
   * Load holders (the slow query). Off where no holders fact is shown or filtered, so a cold
   * default /vaults never waits on it; those facts then say they were not loaded.
   */
  { holders = true }: { holders?: boolean } = {},
): Promise<RiskBySlug> {
  const [l, terms] = await Promise.all([loadAll(holders), termsIn]);
  return Object.fromEntries(u.vaults.map((v) => [v.slug, build(v, u, terms, l)]));
}

/**
 * Risk facts of one product (vault page, compare), from the same batched reads. Pass the page's own
 * holders (lib/vault.ts) so the fact and the holders block show one number.
 */
export async function getRiskFactsFor(
  v: VaultSummary,
  u: Universe,
  termsIn: TermsBySlug | null | Promise<TermsBySlug | null>,
  holders?: { count: number; top10Share: number } | null,
): Promise<RiskFacts> {
  // With the page's own holders the batched read is not needed.
  const [l, terms] = await Promise.all([loadAll(holders === undefined), termsIn]);
  return build(v, u, terms, l, holders);
}
