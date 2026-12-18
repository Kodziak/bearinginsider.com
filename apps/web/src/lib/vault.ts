import 'server-only';
import { getVaultPriceHistory } from './vault-price-history';
import {
  dropNavOutliers,
  MORPHO_VAULT_HISTORY_SOURCE,
  nestHistoryOnchain,
  morphoVaultHistoryEntrySchema,
  type MorphoVaultHistoryEntry,
} from '@bearing/core';
import { sources } from '@bearing/db';
import { PRODUCTS, type Product } from '@bearing/registry';
import { sql } from 'drizzle-orm';
import {
  emberOnchainSeries,
  emberUsesOnchain,
  getUniverse,
  loadKaminoHistory,
  morphoSeries,
  upshiftSeries,
  type VaultSummary,
} from './data';
import { getAave } from './aave';
import { getDb } from './db';
import { getMorpho } from './morpho';
import { isPublicProduct } from './public-products';
import { oncePerRequest } from './request-memo';

const ZERO = '0x0000000000000000000000000000000000000000';
const DAY = 86_400_000;

export interface ContractStatus {
  chainId: number;
  role: string;
  address: string;
  startBlock: number;
  syncedTo: number | null;
  progress: number;
}

export interface ConfigFact {
  event: string;
  value: string;
  vault: string;
  at: string;
  txHash: string;
  chainId: number;
}

export interface VaultDetail {
  summary: VaultSummary;
  product: Product | null;
  /**
   * Daily NAV (Midas), share price (Accountable, Avant senior: Deposit/Withdraw events), PriceSet
   * (Avant junior), navPerShare of TotalAssetsUpdated (Atoma) or the stored API share price
   * (Lagoon, Euler, Morpho).
   */
  priceSeries: { day: number; v: number }[];
  /**
   * How priceSeries was sampled when it is not one point per day: the stored long history of a
   * Morpho vault is monthly, then weekly, then daily. Empty for a plain daily series.
   */
  priceSampling: {
    kind: 'monthly' | 'weekly' | 'daily';
    from: number;
    to: number;
    points: number;
  }[];
  /** First day of the daily-sampled part of priceSeries (epoch ms), null when none. Gaps before it are sampling, not missing data. */
  dailyFrom: number | null;
  /** Atoma only: the operator's posted total assets (USDC) per day, last post of each day. Empty otherwise. */
  assetSeries: { day: number; v: number }[];
  /** Why there is no series, when there is none for a reason other than a backfill. Null otherwise. */
  priceUnavailable: string | null;
  /** NAV feed answers left out of priceSeries as out of range (Midas). */
  droppedPoints: number;
  priceLabel: string;
  /** Where priceSeries comes from, one plain phrase. */
  priceSource: string;
  /** Price change over 30 days, null without enough history. */
  change30d: number | null;
  now: number;
  /** Daily net flows, last 30 days: USD for Midas and Avant (mints minus burns), asset units for Accountable. */
  flows: { day: number; v: number }[];
  holders: { count: number; top10Share: number; largestShare: number; top: number[] } | null;
  supply: number | null;
  /** Accountable and Atoma: exit events seen by the indexer (Withdraw, WithdrawalClaimed). Null for Midas and while backfilling. */
  withdrawals: { count: number; last: string | null } | null;
  liveSince: string | null;
  contracts: ContractStatus[];
  config: ConfigFact[];
  /** Midas: the newest AnswerUpdated of each NAV feed, as indexed. Empty for other providers. */
  feedUpdates: FeedUpdate[];
  /** Midas: fees charged on redemptions, measured from the redemption vault's events. */
  midasFees: MidasFees | null;
}

export interface FeedUpdate {
  chainId: number;
  address: string;
  /** Block time of the update, ISO. */
  at: string;
  nav: number;
  round: string | null;
}

/**
 * Redemption fees as the redemption vault's events record them (feeAmount of each redemption, in
 * product tokens). `rate` is the most common fee ÷ amount among redemptions that paid one.
 */
export interface MidasFees {
  instant: { count: number; withFee: number; rate: number | null; rates: number };
  request: { count: number; withFee: number };
}

type Row = Record<string, unknown>;
async function rows<T extends Row>(query: ReturnType<typeof sql>): Promise<T[]> {
  return (await getDb().execute(query)) as unknown as T[];
}

function inList(values: string[]): string {
  if (values.length === 0) return `('')`;
  return `(${values.map((v) => `'${v.replace(/[^0-9a-fx]/gi, '')}'`).join(',')})`;
}

const addrs = (p: Product, role: string) =>
  p.deployments.flatMap((d) =>
    d.contracts.filter((c) => c.role === role).map((c) => c.address.toLowerCase()),
  );

function change30d(series: { day: number; v: number }[], now: number): number | null {
  const latest = series.at(-1);
  const monthAgo = series.toReversed().find((p) => p.day <= now - 30 * DAY);
  return latest && monthAgo && monthAgo.v > 0 ? latest.v / monthAgo.v - 1 : null;
}

/** One load per request for the page and getReturns(), which both ask for the same product. */
export function getVaultDetail(slug: string): Promise<VaultDetail | null> {
  return oncePerRequest(`vaultDetail:${slug}`, () => loadVaultDetail(slug));
}

/**
 * Only what the share price and the exit terms need: no holders, flows, supply, withdrawals or
 * measured fees (those fields are empty). For lists that read many products at once.
 */
export function getVaultSeries(slug: string): Promise<VaultDetail | null> {
  return oncePerRequest(`vaultSeries:${slug}`, () => loadVaultDetail(slug, true));
}

async function loadVaultDetail(slug: string, seriesOnly = false): Promise<VaultDetail | null> {
  const universe = await getUniverse();
  const summary = universe.vaults.find((v) => v.slug === slug);
  const product = PRODUCTS.find((p) => p.slug === slug) ?? null;
  if (!summary) return null;
  if (summary.morpho) return await morphoDetail(summary, summary.morpho, universe.now);
  if (summary.lagoon) return lagoonDetail(summary, summary.lagoon, universe.now);
  if (summary.euler) return eulerDetail(summary, summary.euler, universe.now);
  if (summary.kamino) return kaminoDetail(summary, summary.kamino, universe.now);
  if (summary.upshift) return upshiftDetail(summary, summary.upshift, universe.now);
  if (summary.nest) return nestDetail(summary, summary.nest, universe.now);
  if (summary.ember) return emberDetail(summary, summary.ember, universe.now);
  if (summary.pareto) return paretoDetail(summary, summary.pareto, universe.now);
  if (summary.wildcat) return wildcatDetail(summary, summary.wildcat, universe.now);
  if (summary.concrete) return concreteDetail(summary, summary.concrete, universe.now);
  if (summary.royco) return roycoDetail(summary, summary.royco, universe.now);
  if (summary.onchain) return onchainDetail(summary, summary.onchain, universe.now);

  const isMidas = summary.provider === 'midas';
  const isAvant = summary.provider === 'avant';
  const isAtoma = summary.provider === 'atoma';
  const holderTokens = product
    ? addrs(
        product,
        isMidas
          ? 'midas.token'
          : isAvant
            ? 'avant.shares'
            : isAtoma
              ? 'atoma.shares'
              : 'accountable.shares',
      )
    : [];
  // avkBTCx has no ERC-4626 events; its price (avkBTC per token) is the PriceStorage PriceSet.
  const priceStorage = product ? addrs(product, 'avant.price_storage') : [];
  const feeds = product ? addrs(product, 'midas.feed') : [];
  const vaults = product
    ? [...addrs(product, 'midas.deposit_vault'), ...addrs(product, 'midas.redemption_vault')]
    : [];
  const all =
    product?.deployments.flatMap((d) => d.contracts.map((c) => c.address.toLowerCase())) ?? [];
  const usd = universe.prices[summary.denomination] ?? 0;

  const redemptionVaults = product ? addrs(product, 'midas.redemption_vault') : [];
  const [
    priceRows,
    supplyRows,
    balanceRows,
    sourceRows,
    configRows,
    flowRows,
    withdrawRows,
    feedRows,
    feeRows,
  ] = await Promise.all([
    isAtoma
      ? // navPerShare is USDC per share scaled by 1e12 (12-decimal shares over 6-decimal USDC);
        // newTotal is the vault's total assets in USDC (6 decimals), same post.
        rows<{ day: Date; v: string; total: string | null }>(sql`
          select date_trunc('day', block_time) as day,
            (array_agg((args->>'newTotal')::numeric order by block_number desc, log_index desc))[1] / 1e6 as total,
            (array_agg((args->>'navPerShare')::numeric order by block_number desc, log_index desc))[1] / 1e12 as v
          from raw_logs where event = 'TotalAssetsUpdated' and address in ${sql.raw(inList(holderTokens))}
          group by 1 order by 1`)
      : isAvant && priceStorage.length > 0
        ? rows<{ day: Date; v: string }>(sql`
          select date_trunc('day', block_time) as day,
            (array_agg((args->>'price')::numeric order by block_number desc, log_index desc))[1] / 1e18 as v
          from raw_logs where event = 'PriceSet' and address in ${sql.raw(inList(priceStorage))}
          group by 1 order by 1`)
        : isMidas
          ? // Feeds on several chains: block numbers do not compare across chains, block time does.
            rows<{ day: Date; v: string }>(sql`
          select date_trunc('day', block_time) as day,
            (array_agg((args->>'data')::numeric order by block_time desc, block_number desc, log_index desc))[1] / 1e8 as v
          from raw_logs where event = 'AnswerUpdated' and address in ${sql.raw(inList(feeds))}
          group by 1 order by 1`)
          : rows<{ day: Date; v: string }>(sql`
          select date_trunc('day', block_time) as day,
            sum((args->>'assets')::numeric) / nullif(sum((args->>'shares')::numeric), 0) as v
          from raw_logs where event in ('Deposit', 'Withdraw') and address in ${sql.raw(inList(holderTokens))}
          group by 1 order by 1`),
    seriesOnly
      ? Promise.resolve([])
      : rows<{ day: Date; net: string }>(sql`
      select date_trunc('day', block_time) as day,
        sum(case when lower(args->>'from') = ${ZERO} then (args->>'value')::numeric else 0 end)
        - sum(case when lower(args->>'to') = ${ZERO} then (args->>'value')::numeric else 0 end) as net
      from raw_logs where event = 'Transfer' and address in ${sql.raw(inList(holderTokens))}
      group by 1 order by 1`),
    seriesOnly
      ? Promise.resolve([])
      : rows<{ balance: string }>(sql`
      with moves as (
        select lower(args->>'to') as holder, (args->>'value')::numeric as amount
          from raw_logs where event = 'Transfer' and address in ${sql.raw(inList(holderTokens))}
        union all
        select lower(args->>'from'), -(args->>'value')::numeric
          from raw_logs where event = 'Transfer' and address in ${sql.raw(inList(holderTokens))}
      )
      select sum(amount) as balance from moves where holder <> ${ZERO}
      group by holder having sum(amount) > 0 order by 1 desc`),
    getDb()
      .select()
      .from(sources)
      .where(sql`${sources.address} in ${sql.raw(inList(all))}`),
    rows<{
      chain_id: number;
      address: string;
      event: string;
      args: Record<string, string>;
      block_time: Date;
      tx_hash: string;
    }>(sql`
      select distinct on (address, event) chain_id, address, event, args, block_time, tx_hash
      from raw_logs
      where address in ${sql.raw(inList(vaults))}
        and event in ('SetMinAmount', 'SetInstantFee', 'SetInstantDailyLimit')
      order by address, event, block_number desc, log_index desc`),
    seriesOnly || isMidas || isAvant
      ? Promise.resolve([] as { day: Date; v: string }[])
      : isAtoma
        ? // USDC in (Deposit) minus USDC claimed out (WithdrawalClaimed), 6 decimals.
          rows<{ day: Date; v: string }>(sql`
          select date_trunc('day', block_time) as day,
            sum(case when event = 'Deposit' then (args->>'assets')::numeric else -(args->>'assets')::numeric end) as v
          from raw_logs where event in ('Deposit', 'WithdrawalClaimed') and address in ${sql.raw(inList(holderTokens))}
            and block_time > now() - interval '30 days'
          group by 1 order by 1`)
        : rows<{ day: Date; v: string }>(sql`
          select date_trunc('day', block_time) as day,
            sum(case when event = 'Deposit' then (args->>'assets')::numeric else -(args->>'assets')::numeric end) as v
          from raw_logs where event in ('Deposit', 'Withdraw') and address in ${sql.raw(inList(holderTokens))}
            and block_time > now() - interval '30 days'
          group by 1 order by 1`),
    seriesOnly || isMidas || (isAvant && priceStorage.length > 0)
      ? Promise.resolve([] as { n: string; last: Date | null }[])
      : rows<{ n: string; last: Date | null }>(sql`
          select count(*) as n, max(block_time) as last
          from raw_logs where event = ${isAtoma ? 'WithdrawalClaimed' : 'Withdraw'} and address in ${sql.raw(inList(holderTokens))}`),
    !seriesOnly && isMidas && feeds.length
      ? rows<{
          chain_id: number;
          address: string;
          block_time: Date;
          data: string;
          round: string | null;
        }>(sql`
          select distinct on (address) chain_id, address, block_time, args->>'data' as data,
            args->>'roundId' as round
          from raw_logs where event = 'AnswerUpdated' and address in ${sql.raw(inList(feeds))}
          order by address, block_number desc, log_index desc`)
      : Promise.resolve([]),
    !seriesOnly && isMidas && redemptionVaults.length
      ? // Instant redemptions log amount, requests amountMTokenIn; both log feeAmount.
        rows<{ kind: string; n: string; with_fee: string; rate: string | null; rates: string }>(sql`
          with r as (
            select case when event like 'RedeemInstant%' then 'instant' else 'request' end as kind,
              (args->>'feeAmount')::numeric as fee,
              coalesce(args->>'amount', args->>'amountMTokenIn')::numeric as amount
            from raw_logs
            where address in ${sql.raw(inList(redemptionVaults))}
              and event in ('RedeemInstant', 'RedeemInstantWithCustomRecipient', 'RedeemRequest',
                            'RedeemRequestWithCustomRecipient')
          )
          select kind, count(*) as n, count(*) filter (where fee > 0) as with_fee,
            mode() within group (order by round(fee / amount, 6)) filter (where fee > 0 and amount > 0) as rate,
            count(distinct round(fee / amount, 6)) filter (where fee > 0 and amount > 0) as rates
          from r group by kind`)
      : Promise.resolve([]),
  ]);

  const decimals = isMidas || isAvant ? 18 : isAtoma ? 12 : 0;
  // Accountable: the daily convertToAssets sample (state_samples) is a share price for every
  // day, where Deposit/Withdraw events only give one on days with activity. Prefer it.
  const sampled =
    !isMidas && !isAvant && !isAtoma && holderTokens.length > 0
      ? await rows<{ day: Date; v: string }>(sql`
          select date_trunc('day', hour) as day,
            (array_agg(share_price order by hour desc))[1]
              / power(10::numeric, ${summary.accountable?.assetDecimals ?? 6}) as v
          from state_samples
          where address in ${sql.raw(inList(holderTokens))} and share_price is not null
          group by 1 order by 1`)
      : [];
  const fromSamples = sampled.length >= 2;
  const rawSeries = (fromSamples ? sampled : priceRows).map((r) => ({
    day: new Date(r.day).getTime(),
    v: Number(r.v),
  }));
  // A Midas feed has answered with an unscaled value (100000 for ~1.0): points more than 50x off
  // the level the feed mostly reports are left out, and counted for the chart caption.
  const { kept: priceSeries, dropped } = isMidas
    ? dropNavOutliers(rawSeries, (p) => p.v)
    : { kept: rawSeries, dropped: [] };
  const latestPrice = priceSeries.at(-1)?.v ?? 1;

  let flows: { day: number; v: number }[];
  if (isMidas || isAvant) {
    // Mints minus burns, valued at the latest price: USD, like Midas.
    const cutoff = Date.now() - 30 * DAY;
    flows = supplyRows
      .map((r) => ({
        day: new Date(r.day).getTime(),
        v: (Number(r.net) / 1e18) * latestPrice * usd,
      }))
      .filter((f) => f.day >= cutoff);
  } else {
    const assetDecimals = isAtoma ? 6 : (summary.accountable?.assetDecimals ?? 6);
    flows = flowRows.map((r) => ({
      day: new Date(r.day).getTime(),
      v: Number(r.v) / 10 ** assetDecimals,
    }));
  }

  const balances = balanceRows.map((r) => Number(r.balance));
  const total = balances.reduce((a, b) => a + b, 0);
  const holders =
    balances.length && total > 0
      ? {
          count: balances.length,
          top10Share: balances.slice(0, 10).reduce((a, b) => a + b, 0) / total,
          largestShare: balances[0]! / total,
          top: balances.slice(0, 10).map((b) => b / total),
        }
      : null;
  const supply = (isMidas || isAvant || isAtoma) && total > 0 ? total / 10 ** decimals : null;

  const head = (chainId: number) => universe.heads[chainId]?.finalized ?? null;
  const byAddr = new Map(sourceRows.map((s) => [`${s.chainId}:${s.address}`, s]));
  const contracts: ContractStatus[] =
    product?.deployments.flatMap((d) =>
      d.contracts.map((c) => {
        const s = byAddr.get(`${d.chainId}:${c.address.toLowerCase()}`);
        const h = head(d.chainId);
        const progress =
          s && h
            ? Math.min(1, (s.syncedTo - s.startBlock + 1) / Math.max(1, h - s.startBlock + 1))
            : 0;
        return {
          chainId: d.chainId,
          role: c.role,
          address: c.address,
          startBlock: c.startBlock ?? 0,
          syncedTo: s?.syncedTo ?? null,
          progress,
        };
      }),
    ) ?? [];

  const config = configRows.map((r) => ({
    event: r.event,
    value:
      r.event === 'SetMinAmount'
        ? (r.args.newAmount ?? '')
        : r.event === 'SetInstantFee'
          ? (r.args.newFee ?? '')
          : (r.args.newLimit ?? ''),
    vault: r.address,
    at: new Date(r.block_time).toISOString(),
    txHash: r.tx_hash,
    chainId: r.chain_id,
  }));

  const firstMint = supplyRows.find((r) => Number(r.net) > 0);

  // Anything derived from event history is only shown once that history is complete:
  // a half-walked contract would report wrong holders, flows and prices.
  // Avant's summary comes from an on-chain snapshot, so its coverage is always "complete":
  // use the indexed contracts' backfill progress instead.
  const complete =
    isAvant || isAtoma
      ? contracts.length > 0 && contracts.every((c) => c.progress >= 0.9999)
      : summary.coverage.complete;
  // Avant's and Atoma's summaries report complete coverage (on-chain snapshot): show the indexer's progress.
  const progress = contracts.length ? Math.min(...contracts.map((c) => c.progress)) : 0;
  return {
    summary: isAvant || isAtoma ? { ...summary, coverage: { progress, complete } } : summary,
    product,
    // State samples are read at a block, not rebuilt from events, so they need no backfill gate.
    priceSeries: complete || fromSamples ? priceSeries : [],
    priceSampling: [],
    dailyFrom: null,
    assetSeries:
      complete && isAtoma
        ? (priceRows as { day: Date; total?: string | null }[]).flatMap((r) =>
            r.total === null || r.total === undefined
              ? []
              : [{ day: new Date(r.day).getTime(), v: Number(r.total) }],
          )
        : [],
    priceUnavailable: null,
    droppedPoints: complete ? dropped.length : 0,
    priceLabel: isMidas ? 'NAV per token' : 'Share price',
    priceSource: isMidas
      ? 'Midas NAV feed (AnswerUpdated, on-chain)'
      : isAtoma
        ? 'NAV per share the operator posts on-chain (TotalAssetsUpdated events), last of each day'
        : fromSamples
          ? 'convertToAssets of the share token, read on-chain once a day'
          : isAvant && priceStorage.length > 0
            ? 'Avant PriceStorage (PriceSet events, on-chain)'
            : 'assets ÷ shares of each day’s Deposit and Withdraw events (on-chain)',
    change30d: complete || fromSamples ? change30d(priceSeries, universe.now) : null,
    now: universe.now,
    flows: complete ? flows : [],
    holders: complete ? holders : null,
    supply: complete ? supply : null,
    withdrawals:
      complete && !isMidas && withdrawRows[0]
        ? {
            count: Number(withdrawRows[0].n),
            last: withdrawRows[0].last ? new Date(withdrawRows[0].last).toISOString() : null,
          }
        : null,
    liveSince: complete && firstMint ? new Date(firstMint.day).toISOString() : null,
    contracts,
    config: complete ? config : [],
    feedUpdates: feedRows.map((r) => ({
      chainId: Number(r.chain_id),
      address: r.address.toLowerCase(),
      at: new Date(r.block_time).toISOString(),
      nav: Number(r.data) / 1e8,
      round: r.round,
    })),
    midasFees: complete && feeRows.length ? midasFeesOf(feeRows) : null,
  };
}

function midasFeesOf(
  r: { kind: string; n: string; with_fee: string; rate: string | null; rates: string }[],
): MidasFees {
  const of = (kind: string) => r.find((x) => x.kind === kind);
  const i = of('instant');
  const q = of('request');
  return {
    instant: {
      count: Number(i?.n ?? 0),
      withFee: Number(i?.with_fee ?? 0),
      rate: i?.rate == null ? null : Number(i.rate),
      rates: Number(i?.rates ?? 0),
    },
    request: { count: Number(q?.n ?? 0), withFee: Number(q?.with_fee ?? 0) },
  };
}

/**
 * Morpho's long history of one vault (morpho:vault-history, written once a day): weekly points for
 * the last year and monthly points since inception, each [ms, total assets, share price]. Only this
 * vault's entry is pulled from the 0.5 MB snapshot, and kept for ten minutes because it changes once
 * a day. Null when the snapshot has no entry for the vault.
 */
const longCache = new Map<string, { at: number; value: MorphoVaultHistoryEntry | null }>();
export async function getMorphoLongHistory(
  chainId: number,
  address: string,
): Promise<MorphoVaultHistoryEntry | null> {
  const key = `${chainId}:${address.toLowerCase()}`;
  const hit = longCache.get(key);
  if (hit && Date.now() - hit.at < 600_000) return hit.value;
  const r = await rows<{ e: unknown }>(sql`
    select e
    from (
      select payload from api_snapshots
      where source = ${MORPHO_VAULT_HISTORY_SOURCE} and status = 200
      order by fetched_at desc limit 1
    ) s, jsonb_array_elements(s.payload->'vaults') e
    where lower(e->>'address') = ${address.toLowerCase()} and (e->>'chainId')::int = ${chainId}
    limit 1`).catch(() => []);
  const parsed = morphoVaultHistoryEntrySchema.safeParse(r[0]?.e);
  const value = parsed.success ? parsed.data : null;
  longCache.set(key, { at: Date.now(), value });
  return value;
}

const priced = (list: MorphoVaultHistoryEntry['weekly']) =>
  list.flatMap(([t, , price]) => (price !== null && price > 0 ? [{ day: t, v: price }] : []));

const seg = (kind: 'monthly' | 'weekly' | 'daily', list: { day: number }[]) =>
  list.length ? [{ kind, from: list[0]!.day, to: list.at(-1)!.day, points: list.length }] : [];

/**
 * A Morpho vault has no indexed contract history: everything comes from the hourly API snapshot
 * (90 daily points) plus the daily long-history snapshot (monthly since inception, weekly for the
 * last year). The two are stitched without overlap: monthly before the first weekly point, weekly
 * before the first daily point. Share prices agree on a shared day, so the join has no step.
 * No holders, flows or backfill status, so those fields are empty and the page hides them.
 */
async function morphoDetail(
  summary: VaultSummary,
  m: NonNullable<VaultSummary['morpho']>,
  now: number,
): Promise<VaultDetail> {
  const long = await getMorphoLongHistory(m.chainId, m.address);
  const daily = morphoSeries(m).map(({ t, nav }) => ({ day: t, v: nav }));
  const dailyFrom = daily[0]?.day ?? Infinity;
  const weeklyAll = priced(long?.weekly ?? []);
  const weeklyFrom = weeklyAll[0]?.day ?? Infinity;
  const weekly = weeklyAll.filter((p) => p.day < dailyFrom);
  const monthly = priced(long?.monthly ?? []).filter(
    (p) => p.day < Math.min(weeklyFrom, dailyFrom),
  );
  const priceSeries = [...monthly, ...weekly, ...daily];
  const priceSampling = [
    ...seg('monthly', monthly),
    ...seg('weekly', weekly),
    ...seg('daily', daily),
  ];
  const longer = monthly.length + weekly.length > 0;
  return {
    summary,
    product: null,
    priceSeries,
    priceSampling: longer ? priceSampling : [],
    dailyFrom: daily[0]?.day ?? null,
    assetSeries: [],
    priceUnavailable: null,
    droppedPoints: 0,
    priceLabel: 'Share price',
    // Stored Read API points up to 4 Dec 2026; rows read on-chain since.
    priceSource: longer
      ? 'Morpho Read API until 4 Dec 2026, on-chain since: one point a month since inception, one a week for the last year, one a day for the last 90 days'
      : 'Morpho Read API until 4 Dec 2026, on-chain since: daily share price of the vault (last 90 days)',
    change30d: change30d(priceSeries, now),
    now,
    flows: [],
    holders: null,
    supply: null,
    withdrawals: null,
    liveSince:
      m.createdAt === null
        ? null
        : new Date(m.createdAt > 1e12 ? m.createdAt : m.createdAt * 1000).toISOString(),
    contracts: [
      {
        chainId: m.chainId,
        role: 'morpho.vault',
        address: m.address,
        startBlock: 0,
        syncedTo: null,
        progress: 1,
      },
    ],
    config: [],
    feedUpdates: [],
    midasFees: null,
  };
}

/**
 * A Lagoon vault: figures are contract reads (the hourly lagoon:vaults snapshot, `onchain`), the
 * price series is the share price read on-chain once a day (vault_tvl_daily, pipeline
 * vault-tvl-history) plus the snapshot's read, so it starts at the vault's deployment (back to a
 * year). A snapshot row without contract reads falls back to the share price stored from Lagoon's
 * API. No holders, flows or backfill status, so those fields are empty and the page hides them.
 */
async function lagoonDetail(
  summary: VaultSummary,
  l: NonNullable<VaultSummary['lagoon']>,
  now: number,
): Promise<VaultDetail> {
  const daily = await getVaultPriceHistory(l.chainId, l.address).catch(() => []);
  const onchain = daily.length > 0;
  const history = onchain
    ? daily.map((p) => ({ day: new Date(p.day), v: String(p.price) }))
    : await rows<{ day: Date; v: string | null }>(sql`
    select s.day, e->>'sharePrice' as v
    from (
      select distinct on (date_trunc('day', fetched_at)) date_trunc('day', fetched_at) as day, payload
      from api_snapshots
      where source = 'lagoon:vaults' and status = 200 and fetched_at > now() - interval '400 days'
      order by date_trunc('day', fetched_at), fetched_at desc
    ) s, jsonb_array_elements(s.payload->'vaults') e
    where lower(e->>'address') = ${l.address.toLowerCase()} and (e->>'chainId')::int = ${l.chainId}
    order by 1`).catch(() => []);
  const priceSeries = history
    .filter((r) => r.v !== null && Number(r.v) > 0)
    .map((r) => ({ day: new Date(r.day).getTime(), v: Number(r.v) }));
  // Today's point is the snapshot the summary reads, so the series always ends at the figure shown.
  const today = Math.floor(new Date(l.fetchedAt).getTime() / DAY) * DAY;
  if (l.sharePrice !== null && l.sharePrice > 0 && priceSeries.at(-1)?.day !== today)
    priceSeries.push({ day: today, v: l.sharePrice });
  const first = priceSeries[0];
  return {
    summary,
    product: null,
    priceSeries,
    priceSampling: [],
    dailyFrom: null,
    assetSeries: [],
    priceUnavailable:
      priceSeries.length >= 2
        ? null
        : l.sharePrice === null
          ? 'The vault contract gave no share price at this snapshot.'
          : `BearingInsider has read this vault’s share price only since ${first ? new Date(first.day).toISOString().slice(0, 10) : 'today'}. The chart appears once there are two days.`,
    droppedPoints: 0,
    priceLabel: 'Share price',
    priceSource: onchain
      ? 'Vault contract (convertToAssets of one share), read on-chain at 00:00 UTC each day'
      : 'Lagoon API (pricePerShare), one stored snapshot per day',
    change30d: change30d(priceSeries, now),
    now,
    flows: [],
    holders: null,
    supply: null,
    withdrawals: null,
    // The first on-chain daily reading is the deployment day unless the series starts at the
    // backfill limit (365 days); then, and for rows without reads, Lagoon's stated inception.
    liveSince:
      onchain && daily[0]!.day > now - 360 * DAY
        ? new Date(daily[0]!.day).toISOString()
        : l.inceptionAt === null
          ? null
          : new Date(l.inceptionAt * 1000).toISOString(),
    contracts: [
      {
        chainId: l.chainId,
        role: 'lagoon.vault',
        address: l.address,
        startBlock: 0,
        syncedTo: null,
        progress: 1,
      },
    ],
    config: [],
    feedUpdates: [],
    midasFees: null,
  };
}

/**
 * An Euler vault comes from the hourly euler:vaults snapshot, whose figures are read from the vault
 * contract. The price series is the vault's share price (assets per share, which grows as
 * borrowers pay interest): convertToAssets of one whole share, read by our indexer at the last
 * block before 00:00 UTC each day (vault_tvl_daily, backfilled from archive reads), the series the
 * 30-day APY uses too. Today's point is the snapshot's own read.
 */
async function eulerDetail(
  summary: VaultSummary,
  e: NonNullable<VaultSummary['euler']>,
  now: number,
): Promise<VaultDetail> {
  const history = await rows<{ day: string; v: string; d: number }>(sql`
    select day::text as day, share_price::text as v, asset_decimals as d
    from vault_tvl_daily
    where chain_id = ${e.chainId} and vault = ${e.address.toLowerCase()}
      and share_price is not null and day >= current_date - 400
    order by day`).catch(() => []);
  const priceSeries = history
    .map((r) => ({ day: Date.parse(`${r.day}T00:00:00Z`), v: Number(r.v) / 10 ** Number(r.d) }))
    .filter((p) => Number.isFinite(p.v) && p.v > 0);
  const today = Math.floor(new Date(e.fetchedAt).getTime() / DAY) * DAY;
  if (e.sharePrice !== null && e.sharePrice > 0 && priceSeries.at(-1)?.day !== today)
    priceSeries.push({ day: today, v: e.sharePrice });
  const first = priceSeries[0];
  const contract = (role: string, address: string): ContractStatus => ({
    chainId: e.chainId,
    role,
    address,
    startBlock: 0,
    syncedTo: null,
    progress: 1,
  });
  return {
    summary,
    product: null,
    priceSeries,
    priceSampling: [],
    dailyFrom: null,
    assetSeries: [],
    priceUnavailable:
      priceSeries.length >= 2
        ? null
        : e.sharePrice === null
          ? 'The vault contract gave no share price at the last read.'
          : `BearingInsider has read this vault’s share price only since ${first ? new Date(first.day).toISOString().slice(0, 10) : 'today'}. The chart appears once there are two days.`,
    droppedPoints: 0,
    priceLabel: 'Share price',
    priceSource: `vault contract, convertToAssets (${e.asset.symbol} per share), last block of each UTC day, last 400 days`,
    change30d: change30d(priceSeries, now),
    now,
    flows: [],
    holders: null,
    supply: null,
    withdrawals: null,
    liveSince: e.createdAt,
    contracts: [
      contract('euler.vault', e.address),
      ...(e.irm ? [contract('euler.irm', e.irm.address)] : []),
      ...(e.governor ? [contract('euler.governor', e.governor)] : []),
      ...(e.hooks.target ? [contract('euler.hook', e.hooks.target)] : []),
    ],
    config: [],
    feedUpdates: [],
    midasFees: null,
  };
}

/**
 * A Kamino vault comes from an hourly snapshot (vault and reserve accounts read on Solana, holders
 * and rewards from Kamino's API) plus a stored daily series (kamino:vault-history). The price
 * series is tokens per share (deposit tokens one share redeems for), one point a day: our chain
 * read since 2026-12-18, Kamino's API points before. No contracts: Solana accounts are not EVM
 * contracts and the contract checks do not apply; the addresses are in the Kamino facts card.
 */
async function kaminoDetail(
  summary: VaultSummary,
  k: NonNullable<VaultSummary['kamino']>,
  now: number,
): Promise<VaultDetail> {
  const hist = await loadKaminoHistory();
  const priceSeries = (hist?.snapshot.vaults[k.address] ?? []).map((p) => ({
    day: Date.parse(p.day),
    v: p.tokensPerShare,
  }));
  const first = priceSeries[0];
  return {
    summary,
    product: null,
    priceSeries,
    priceSampling: [],
    dailyFrom: first ? first.day : null,
    assetSeries: [],
    priceUnavailable:
      priceSeries.length >= 2
        ? null
        : 'BearingInsider has stored fewer than two days of this vault’s share price. The chart appears once there are two.',
    droppedPoints: 0,
    priceLabel: 'Tokens per share',
    priceSource: k.chain
      ? `Vault account on Solana (${k.asset.symbol} one share redeems for), one point a day${k.series?.apiUntil ? `; days to ${k.series.apiUntil} as Kamino’s API reported them` : ''}`
      : `Kamino API (${k.asset.symbol} one share redeems for), one point a day`,
    change30d: change30d(priceSeries, now),
    now,
    flows: [],
    holders: null,
    supply: null,
    withdrawals: null,
    liveSince: k.createdAt,
    contracts: [],
    config: [],
    feedUpdates: [],
    midasFees: null,
  };
}

/**
 * An Upshift vault comes from an hourly snapshot: Upshift's API list, plus contract reads for EVM
 * vaults on chains we read, which carry the share price at the last block of each UTC day. The
 * API list carries no share-price series, so a vault we do not read on-chain has no chart. No
 * contract sync: the live figures are in the facts card, addresses linked to the chain's explorer.
 */
function upshiftDetail(
  summary: VaultSummary,
  u: NonNullable<VaultSummary['upshift']>,
  now: number,
): VaultDetail {
  const priceSeries = upshiftSeries(u).map(([day, v]) => ({ day, v }));
  const symbol = u.onchain?.asset.symbol ?? 'asset';
  return {
    summary,
    product: null,
    priceSeries,
    priceSampling: [],
    dailyFrom: priceSeries[0]?.day ?? null,
    assetSeries: [],
    priceUnavailable:
      priceSeries.length >= 2
        ? null
        : u.onchain
          ? 'The vault’s daily share price is still being read on-chain.'
          : 'Upshift’s API list gives no share-price history, and BearingInsider does not read this vault’s chain.',
    droppedPoints: 0,
    priceLabel: 'Share price',
    priceSource:
      priceSeries.length >= 2
        ? `Vault contract, read on-chain at the last block of each UTC day (${symbol} per share)`
        : 'Upshift API',
    change30d: priceSeries.length >= 2 ? change30d(priceSeries, now) : null,
    now,
    flows: [],
    holders: null,
    supply: null,
    withdrawals: null,
    liveSince: u.startDate,
    contracts: [],
    config: [],
    feedUpdates: [],
    midasFees: null,
  };
}

/**
 * A Nest (Plume) vault comes from the nest:vaults snapshot taken every 6 hours: Nest's Core API for
 * the catalogue, Plume reads for the share price, whose daily history (120 days) is rebuilt from the
 * accountant's rate updates. No contract sync: the addresses (share token, accountant, teller) are
 * in the Nest facts card, linked to Plume's explorer.
 */
function nestDetail(
  summary: VaultSummary,
  n: NonNullable<VaultSummary['nest']>,
  now: number,
): VaultDetail {
  const priceSeries = n.history.map(([day, v]) => ({ day, v }));
  return {
    summary,
    product: null,
    priceSeries,
    priceSampling: [],
    dailyFrom: priceSeries[0]?.day ?? null,
    assetSeries: [],
    priceUnavailable:
      priceSeries.length >= 2
        ? null
        : 'Fewer than two days of this vault’s share price are stored.',
    droppedPoints: 0,
    priceLabel: 'Share price',
    priceSource: nestHistoryOnchain(n)
      ? 'Accountant rate on Plume at the end of each UTC day, read on chain (base asset per share), last 120 days'
      : 'Daily share price on Plume (USD per share), last 120 days: from the accountant’s rate updates read on chain, earlier days as Nest’s API reports them',
    change30d: change30d(priceSeries, now),
    now,
    flows: [],
    holders: null,
    supply: null,
    withdrawals: null,
    liveSince: null,
    contracts: [],
    config: [],
    feedUpdates: [],
    midasFees: null,
  };
}

/**
 * A Wildcat market: the snapshot carries one reading of the scale factor per UTC day from our own
 * reads, so the series starts when we started reading. The token rebases: the scale factor is what
 * a unit of the first deposit has grown to, and only grows.
 */
function wildcatDetail(
  summary: VaultSummary,
  w: NonNullable<VaultSummary['wildcat']>,
  now: number,
): VaultDetail {
  const priceSeries = w.history.map(([day, v]) => ({ day, v }));
  return {
    summary,
    product: null,
    priceSeries,
    priceSampling: [],
    dailyFrom: priceSeries[0]?.day ?? null,
    assetSeries: [],
    priceUnavailable:
      priceSeries.length >= 2
        ? null
        : `BearingInsider has read this market’s scale factor only since ${w.history[0] ? new Date(w.history[0][0]).toISOString().slice(0, 10) : 'today'}. The chart appears once there are two days.`,
    droppedPoints: 0,
    priceLabel: 'Scale factor',
    priceSource: `Market contract (currentState().scaleFactor), ${w.asset.symbol} per unit deposited, one read per UTC day`,
    change30d: change30d(priceSeries, now),
    now,
    flows: [],
    holders: null,
    supply: null,
    withdrawals: null,
    liveSince: w.createdAt,
    contracts: [
      {
        chainId: w.chainId,
        role: 'wildcat.market',
        address: w.address,
        startBlock: w.createdBlock ?? 0,
        syncedTo: null,
        progress: 1,
      },
    ],
    config: [],
    feedUpdates: [],
    midasFees: null,
  };
}

/** An Ember vault: the snapshot carries its daily share price. The facts card has the contracts. */
function emberDetail(
  summary: VaultSummary,
  e: NonNullable<VaultSummary['ember']>,
  now: number,
): VaultDetail {
  const onchain = emberUsesOnchain(e);
  const priceSeries = (onchain ? emberOnchainSeries(e) : e.history).map(([day, v]) => ({ day, v }));
  return {
    summary,
    product: null,
    priceSeries,
    priceSampling: [],
    dailyFrom: priceSeries[0]?.day ?? null,
    assetSeries: [],
    priceUnavailable:
      priceSeries.length >= 2
        ? null
        : 'Ember’s API gave fewer than two days of this vault’s share price.',
    droppedPoints: 0,
    priceLabel: 'Share price',
    priceSource: onchain
      ? `Vault contract rate, read on-chain at the last block of each UTC day (${e.deposit.symbol} per share)`
      : `Ember API, daily share price (${e.deposit.symbol} per share), last 120 days`,
    change30d: change30d(priceSeries, now),
    now,
    flows: [],
    holders: null,
    supply: null,
    withdrawals: null,
    liveSince: null,
    contracts: [],
    config: [],
    feedUpdates: [],
    midasFees: null,
  };
}

/**
 * A Pareto vault: the snapshot carries the share price at the last block of each UTC day plus the
 * head read. The price steps when an epoch settles. The contracts are in the facts card.
 */
function paretoDetail(
  summary: VaultSummary,
  p: NonNullable<VaultSummary['pareto']>,
  now: number,
): VaultDetail {
  const priceSeries = p.history.map(([day, v]) => ({ day, v }));
  const head = Date.parse(p.blockAt);
  if (p.sharePrice !== null && Number.isFinite(head) && head > (priceSeries.at(-1)?.day ?? 0))
    priceSeries.push({ day: head, v: p.sharePrice });
  return {
    summary,
    product: null,
    priceSeries,
    priceSampling: [],
    dailyFrom: priceSeries[0]?.day ?? null,
    assetSeries: [],
    priceUnavailable:
      priceSeries.length >= 2
        ? null
        : 'Fewer than two days of this vault’s share price have been read.',
    droppedPoints: 0,
    priceLabel: 'Share price',
    priceSource: `vault contract, tranchePrice (${p.asset.symbol} per AA token), last block of each UTC day, last 120 days`,
    change30d: change30d(priceSeries, now),
    now,
    flows: [],
    holders: null,
    supply: null,
    withdrawals: null,
    liveSince: null,
    contracts: [],
    config: [],
    feedUpdates: [],
    midasFees: null,
  };
}

/**
 * A Concrete vault: the snapshot carries the share price (convertToAssets) at the last block of each
 * UTC day plus the head read. Stable has no archive node, so its days start at our first run.
 */
/** A Royco tranche of Blockhouse's vault: NAV per tranche token at the last block of each UTC day. */
function roycoDetail(
  summary: VaultSummary,
  r: NonNullable<VaultSummary['royco']>,
  now: number,
): VaultDetail {
  const priceSeries = r.history.map(([day, v]) => ({ day, v }));
  const head = Date.parse(r.blockAt);
  if (r.sharePrice !== null && Number.isFinite(head) && head > (priceSeries.at(-1)?.day ?? 0))
    priceSeries.push({ day: head, v: r.sharePrice });
  return {
    summary,
    product: null,
    priceSeries,
    priceSampling: [],
    dailyFrom: priceSeries[0]?.day ?? null,
    assetSeries: [],
    priceUnavailable:
      priceSeries.length >= 2
        ? null
        : 'Fewer than two days of this tranche’s NAV per share have been read.',
    droppedPoints: 0,
    priceLabel: 'NAV per share',
    priceSource:
      'tranche contract, convertToAssets (USDC NAV per tranche token), last block of each UTC day since the market was deployed',
    change30d: change30d(priceSeries, now),
    now,
    flows: [],
    holders: null,
    supply: null,
    withdrawals: null,
    liveSince: null,
    contracts: [],
    config: [],
    feedUpdates: [],
    midasFees: null,
  };
}

function concreteDetail(
  summary: VaultSummary,
  c: NonNullable<VaultSummary['concrete']>,
  now: number,
): VaultDetail {
  const priceSeries = c.history.map(([day, v]) => ({ day, v }));
  const head = Date.parse(c.blockAt);
  if (c.sharePrice !== null && Number.isFinite(head) && head > (priceSeries.at(-1)?.day ?? 0))
    priceSeries.push({ day: head, v: c.sharePrice });
  return {
    summary,
    product: null,
    priceSeries,
    priceSampling: [],
    dailyFrom: priceSeries[0]?.day ?? null,
    assetSeries: [],
    priceUnavailable:
      priceSeries.length >= 2
        ? null
        : 'Fewer than two days of this vault’s share price have been read.',
    droppedPoints: 0,
    priceLabel: 'Share price',
    priceSource: `vault contract, convertToAssets (${c.asset.symbol} per share), ${c.historyKind === 'archive' ? 'last block of each UTC day, last 120 days' : 'recorded at each run of BearingInsider, no archive node on this chain'}`,
    change30d: change30d(priceSeries, now),
    now,
    flows: [],
    holders: null,
    supply: null,
    withdrawals: null,
    liveSince: null,
    contracts: [],
    config: [],
    feedUpdates: [],
    midasFees: null,
  };
}

/**
 * A savings token read on-chain: the snapshot carries its daily share price from archive reads.
 * The contracts (share token, price source, queue) are in the facts card.
 */
function onchainDetail(
  summary: VaultSummary,
  o: NonNullable<VaultSummary['onchain']>,
  now: number,
): VaultDetail {
  const priceSeries = o.history.map((h) => ({ day: h.t, v: h.nav }));
  const unit = o.product.asset.symbol;
  return {
    summary,
    product: null,
    priceSeries,
    priceSampling: [],
    dailyFrom: priceSeries[0]?.day ?? null,
    assetSeries: [],
    priceUnavailable:
      priceSeries.length >= 2 ? null : 'Fewer than two days of this token’s price have been read.',
    droppedPoints: 0,
    priceLabel: o.product.price.kind === 'oracle' ? 'Price' : 'Share price',
    priceSource:
      o.product.price.kind === 'oracle'
        ? `${o.product.price.description} oracle, on-chain, one read a day (${unit} per token)`
        : `Contract’s own conversion (convertToAssets), on-chain, one read a day (${unit} per share)`,
    change30d: change30d(priceSeries, now),
    now,
    flows: [],
    holders: null,
    supply: null,
    withdrawals: null,
    liveSince: null,
    contracts: [],
    config: [],
    feedUpdates: [],
    midasFees: null,
  };
}

/* ------------------------------------------------------------------------------------------ *
 * Extra facts of the vault page, each loaded once from the page.
 * ------------------------------------------------------------------------------------------ */

export interface FlowsYear {
  /** Unit of the amounts: the product's own unit, shares valued at the latest price. */
  unit: string;
  /** What the amounts are, one sentence. */
  basis: string;
  /** Calendar months, oldest first; the last one is month to date. */
  months: { month: number; minted: number; burned: number; days: number }[];
  /** Last day with a stored supply row, epoch ms. */
  asOf: number;
}

/**
 * Gross mints and burns of the share token over the last twelve calendar months, from daily_supply
 * (Transfer events from and to the zero address). Valued at the latest price in the product's own
 * unit, never USD. Null while the contract history is still being read, or when there is no row.
 */
export async function getFlowsYear(d: VaultDetail): Promise<FlowsYear | null> {
  const v = d.summary;
  const role =
    v.provider === 'midas'
      ? 'midas.token'
      : v.provider === 'avant'
        ? 'avant.shares'
        : v.provider === 'atoma'
          ? 'atoma.shares'
          : v.provider === 'accountable'
            ? 'accountable.shares'
            : null;
  if (!role || !d.product || !v.coverage.complete) return null;
  const tokens = addrs(d.product, role);
  const price = d.priceSeries.at(-1)?.v;
  if (tokens.length === 0 || price === undefined) return null;
  const decimals =
    v.provider === 'atoma'
      ? 12
      : v.provider === 'accountable'
        ? (v.accountable?.assetDecimals ?? 6)
        : 18;
  const unit =
    v.provider === 'midas'
      ? v.denomination
      : v.provider === 'avant'
        ? (v.earn?.assetSymbol ?? v.denomination)
        : v.provider === 'atoma'
          ? (v.atoma?.asset.symbol ?? 'USDC')
          : (v.accountable?.assetSymbol ?? v.denomination);
  const r = await rows<{ m: Date; minted: string; burned: string; days: string; last: Date }>(sql`
    select date_trunc('month', day) as m, sum(minted) as minted, sum(burned) as burned,
      count(*) as days, max(day) as last
    from daily_supply
    where address in ${sql.raw(inList(tokens))}
      and day >= date_trunc('month', now() - interval '11 months')
    group by 1 order by 1`).catch(() => []);
  if (r.length === 0) return null;
  const scale = 10 ** decimals;
  return {
    unit,
    basis: `Share tokens minted and burned, at the latest ${v.provider === 'midas' ? 'NAV' : 'share price'} of ${price.toFixed(v.provider === 'midas' ? 6 : 4)} ${unit} per token`,
    months: r.map((x) => ({
      month: new Date(x.m).getTime(),
      minted: (Number(x.minted) / scale) * price,
      burned: (Number(x.burned) / scale) * price,
      days: Number(x.days),
    })),
    asOf: Math.max(...r.map((x) => new Date(x.last).getTime())),
  };
}

export interface AccountableExtra {
  /** CREDIT or YIELD as Accountable labels the loan, null when not given. */
  label: string | null;
  debtUsd: number | null;
  /** Annualised APY since inception, ratio, null when not given. */
  apyInception: number | null;
  fetchedAt: string;
}

const numOrNull = (t: string | null) =>
  t === null || !Number.isFinite(Number(t)) ? null : Number(t);

/** Fields of Accountable's API that the typed snapshot does not carry, read for one loan id. */
export async function getAccountableExtra(id: number): Promise<AccountableExtra | null> {
  const r = await rows<{
    label: string | null;
    debt: string | null;
    inception: string | null;
    fetched_at: Date;
  }>(sql`
    select e->>'loan_label' as label, e->>'debt_usd' as debt, e->>'apy_inception_annualized' as inception,
      s.fetched_at
    from (
      select payload, fetched_at from api_snapshots
      where source = 'accountable' and status = 200 order by fetched_at desc limit 1
    ) s,
    jsonb_array_elements(coalesce(s.payload->'items', '[]'::jsonb) || coalesce(s.payload->'private_items', '[]'::jsonb)) e
    where (e->>'id') = ${String(id)}
    limit 1`).catch(() => []);
  const x = r[0];
  if (!x) return null;
  const inception = numOrNull(x.inception);
  return {
    label: x.label,
    debtUsd: numOrNull(x.debt),
    apyInception: inception === null ? null : inception / 100,
    fetchedAt: new Date(x.fetched_at).toISOString(),
  };
}

export interface CollateralUse {
  morpho: {
    id: string;
    chainId: number;
    loan: string;
    collateral: string;
    /** Token contract addresses, for the marks. */
    loanAddress: string;
    collateralAddress: string;
    lltv: number;
    borrowApy: number | null;
    supplyUsd: number | null;
    small: boolean;
  }[];
  tydro: {
    id: string;
    chainId: number;
    symbol: string;
    /** Reserve asset address, for the mark. */
    asset: string;
    ltv: number;
    liquidationThreshold: number;
    supplyUsd: number;
    frozen: boolean;
    paused: boolean;
  }[];
  morphoAt: string | null;
  tydroAt: string | null;
}

/** Morpho markets and Tydro reserves that take this product's token as collateral. */
export async function getCollateralUse(d: VaultDetail): Promise<CollateralUse> {
  const slug = d.summary.slug;
  const tokens = new Set(
    (d.product?.deployments ?? []).flatMap((x) =>
      x.contracts.map((c) => `${x.chainId}:${c.address.toLowerCase()}`),
    ),
  );
  const [morpho, aave] = await Promise.all([
    getMorpho().catch(() => null),
    getAave().catch(() => null),
  ]);
  return {
    morpho: (morpho?.markets ?? [])
      .filter((m) => m.collateral.product?.slug === slug)
      .toSorted((a, b) => (b.supplyUsd ?? 0) - (a.supplyUsd ?? 0))
      .map((m) => ({
        id: m.id,
        chainId: m.chainId,
        loan: m.loan.symbol,
        collateral: m.collateral.symbol,
        loanAddress: m.loan.address,
        collateralAddress: m.collateral.address,
        lltv: m.lltv,
        borrowApy: m.borrowApy,
        supplyUsd: m.supplyUsd,
        small: m.small,
      })),
    tydro: (aave?.reserves ?? [])
      .filter(
        (r) =>
          tokens.has(`${r.chainId}:${r.asset.toLowerCase()}`) &&
          r.usageAsCollateralEnabled &&
          r.isActive &&
          r.ltv > 0,
      )
      .map((r) => ({
        id: r.id,
        chainId: r.chainId,
        symbol: r.symbol,
        asset: r.asset,
        ltv: r.ltv,
        liquidationThreshold: r.liquidationThreshold,
        supplyUsd: r.totalSuppliedUsd,
        frozen: r.isFrozen,
        paused: r.isPaused,
      })),
    morphoAt: morpho?.snapshotAt ?? null,
    tydroAt: aave?.snapshotAt ?? null,
  };
}

export interface ProductRef {
  slug: string;
  name: string;
}

/** Product behind each on-chain address BearingInsider knows: registry contracts and listed vaults. */
export function productIndex(vaults: VaultSummary[]): Map<string, ProductRef> {
  const out = new Map<string, ProductRef>();
  for (const p of PRODUCTS.filter((x) => isPublicProduct(x.slug)))
    for (const d of p.deployments)
      for (const c of d.contracts)
        out.set(`${d.chainId}:${c.address.toLowerCase()}`, { slug: p.slug, name: p.name });
  for (const v of vaults) {
    const at = v.morpho ?? v.lagoon ?? v.euler;
    if (at) out.set(`${at.chainId}:${at.address.toLowerCase()}`, { slug: v.slug, name: v.name });
  }
  return out;
}
