import { getTbill, tbillIsStale } from '@/lib/benchmarks';
import { getCompound } from '@/lib/compound';
import { getCurvance } from '@/lib/curvance';
import { getUniverse } from '@/lib/data';
import { getPendleSnapshot } from '@/lib/fixed-rates.server';
import { chainLabel, utcStamp } from '@/lib/format';
import { getStatusTimes } from '@/lib/status-times';
import { DataStatusPanel, type SourceRow } from './data-status-panel';

const MIN = 60_000;
const HOUR = 60 * MIN;
/** Indexer heads move every few minutes. */
const HEAD_STALE_MS = 15 * MIN;
/** Snapshot sources run hourly: three hours old means a missed run. */
const API_STALE_MS = 3 * HOUR;
// Nest and Ember run every 6 hours: stale once a run is missed.
const SIX_HOURLY_STALE_MS = 13 * HOUR;
/** Morpho snapshots are read less often. */
const MORPHO_STALE_MS = 6 * HOUR;

/** Same size as the loaded block, so the sidebar and sheet do not shift while it streams in. */
export function DataStatusFallback() {
  return <div className="h-[96px] rounded-xl border border-chrome-rule" aria-hidden />;
}

const stamp = (iso: string | number) => utcStamp(iso);

function age(ms: number): string {
  const min = Math.round(ms / MIN);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

/** A source whose last run carried some pools or markets from an earlier block: stale, and says why. */
const partly = (rows: SourceRow[], failed: number, what: string): SourceRow[] =>
  failed
    ? rows.map((r) => ({
        ...r,
        stale: true,
        title: [r.title, `${failed} ${what} not read this run, shown from an earlier block`]
          .filter(Boolean)
          .join(' · '),
      }))
    : rows;

/** Per-source freshness and a status headline, in the sidebar and the menu sheet. */
export async function DataStatus() {
  const [u, tbill, compound, curvance, pendle, times] = await Promise.all([
    getUniverse(),
    getTbill().catch(() => null),
    getCompound(),
    getCurvance(),
    getPendleSnapshot().catch(() => null),
    getStatusTimes(),
  ]);
  const chains = [
    ...new Set([
      ...u.vaults.flatMap((v) => v.chains),
      ...(u.aave?.snapshot.markets.map((m) => m.chainId) ?? []),
      ...(compound?.markets.map((m) => m.chainId) ?? []),
      ...(curvance ? [curvance.chainId] : []),
    ]),
  ];
  // aave:markets holds Tydro and Avant, and since the pool list grew also Aave v3 on Ethereum and
  // SparkLend. A pool that failed its last read is carried from an earlier run: the row says so.
  const aaveSnap = u.aave?.snapshot;
  const aaveLabel = aaveSnap?.markets.some((m) => m.protocol !== 'tydro')
    ? 'Aave v3, SparkLend, Tydro and Avant'
    : 'Tydro and Avant';
  const aaveFailed = aaveSnap?.failed?.length ?? 0;
  const compoundFailed = compound?.markets.filter((m) => m.carried).length ?? 0;
  const freshest = Object.values(u.heads)
    .map((h) => h.at)
    .toSorted()
    .at(-1);

  const timed = (
    label: string,
    at: string | number | null | undefined,
    staleAfter: number,
    missing: 'omit' | 'note' = 'omit',
  ): SourceRow[] => {
    if (!at) return missing === 'note' ? [{ label, age: 'no snapshot', stale: true }] : [];
    const t = new Date(at).getTime();
    if (Number.isNaN(t)) return [];
    const ms = Math.max(0, u.now - t);
    return [{ label, age: age(ms), title: stamp(t), stale: ms > staleAfter }];
  };

  const heads: SourceRow[] = Object.entries(u.heads)
    .toSorted(([a], [b]) => Number(a) - Number(b))
    .flatMap(([chainId, h]) => timed(`${chainLabel(Number(chainId))} head`, h.at, HEAD_STALE_MS));
  const apis: SourceRow[] = [
    // Share-contract reads, hourly; the vault list, capacity, fees and terms are Accountable's API.
    ...timed('Accountable vaults, on-chain', u.accountableOnchainAt, API_STALE_MS),
    ...timed('Accountable API', u.accountableFetchedAt, API_STALE_MS, 'note'),
    // The time of the Morpho vaults snapshot, read on-chain (morpho-vaults-onchain).
    ...timed('Morpho vaults, on-chain', u.morphoFetchedAt, MORPHO_STALE_MS, 'note'),
    // USD prices behind Morpho market totals; they stop moving when the price source is not answering.
    ...timed('Morpho USD prices', times.morphoPrices, MORPHO_STALE_MS),
    // Contract reads, hourly; the vault list and curator names behind them are Lagoon's API.
    ...timed('Lagoon vaults, on-chain', u.lagoon?.fetchedAt, API_STALE_MS),
    ...timed(
      'Lagoon API (vault list)',
      u.lagoon?.snapshot.apiFetchedAt ?? u.lagoon?.fetchedAt,
      API_STALE_MS,
    ),
    ...timed('Euler vaults, on-chain', u.euler?.fetchedAt, API_STALE_MS),
    // Vaults, reserves, farm rewards and holders read on Solana; Kamino's own APY windows and its
    // vault and reserve incentive APYs still from its API.
    ...timed(
      u.kamino?.snapshot.vaults.some((v) => v.holdersRead?.src === 'chain')
        ? 'Kamino, on-chain (incentives, APY windows: API)'
        : u.kamino?.snapshot.slot
          ? 'Kamino, on-chain and API'
          : 'Kamino API',
      u.kamino?.fetchedAt,
      API_STALE_MS,
    ),
    // Contracts on Ethereum, Monad and Base; the list, names, rewards and the vaults on other
    // chains are Upshift's API .
    ...timed(
      'Upshift vaults, on-chain (list, rewards, other chains: Upshift API)',
      u.upshift?.fetchedAt,
      API_STALE_MS,
    ),
    // Nest: catalogue, share price, fees, TVL and holdings in other Nest vaults read on chain;
    // holders, targets, deposit assets, chains, the liquidity schedule and TVL history from its API.
    ...timed(
      'Nest vaults, on-chain (holders, targets, schedule, chains, TVL history: Nest API)',
      u.nest?.fetchedAt,
      SIX_HOURLY_STALE_MS,
    ),
    // Contracts on Ethereum, Monad and Base and vault objects on Sui; the list, performance fee,
    // terms, the price history of Sui-only vaults and the TVL of Pharos and of coins with no USD
    // price (SUI, BLUE, BTCvc) are Ember's API.
    ...timed(
      'Ember vaults, on-chain (list, terms, Sui APY, some TVL: Ember API)',
      u.ember?.fetchedAt,
      SIX_HOURLY_STALE_MS,
    ),
    ...timed('Pareto vaults, on-chain', u.pareto?.fetchedAt, API_STALE_MS),
    ...timed('Wildcat markets, on-chain', u.wildcat?.fetchedAt, API_STALE_MS),
    ...timed('Concrete vaults, on-chain', u.concrete?.fetchedAt, API_STALE_MS),
    ...timed('Blockhouse vault, on-chain', u.blockhouse?.fetchedAt, API_STALE_MS),
    ...timed('Savings tokens, on-chain', u.onchain?.fetchedAt, API_STALE_MS),
    ...timed(
      'Atoma vaults, on-chain (points, venues: Atoma API)',
      u.atoma?.fetchedAt,
      API_STALE_MS,
    ),
    ...partly(timed(aaveLabel, u.aave?.fetchedAt, API_STALE_MS), aaveFailed, 'pools'),
    ...partly(
      timed('Compound v3, on-chain', compound?.snapshotAt, API_STALE_MS),
      compoundFailed,
      'markets',
    ),
    ...timed('Curvance, on-chain', curvance?.snapshotAt, API_STALE_MS),
    ...timed('Pendle, on-chain', pendle?.fetchedAt, API_STALE_MS),
    // Supply, multipliers, pause state, DEX prices and Backpack are contract reads; the token
    // names, ISINs and issuer catalogues, Backed's quotes and dividend amounts are the issuers' APIs.
    ...timed('Tokenized equities, on-chain (catalogue: issuer APIs)', times.equities, API_STALE_MS),
    ...(u.rewardsFetchedAt
      ? timed('Merkl rewards', u.rewardsFetchedAt, Number.POSITIVE_INFINITY).map((r) => ({
          ...r,
          stale: !u.rewardsFresh,
        }))
      : []),
  ];
  const tbillRow: SourceRow[] = tbill
    ? [
        {
          label: 'T-bill benchmark',
          age: `quote of ${stamp(Date.parse(`${tbill.date}T00:00:00Z`)).replace(/, \d\d:\d\d UTC/, '')}`,
          title: `Fetched ${stamp(tbill.fetchedAt)}`,
          // Weekends and a holiday are not a miss: stale only past two business days.
          stale: tbillIsStale(tbill.date, u.now),
        },
      ]
    : [];

  const headStale = heads.every((r) => r.stale);
  const otherStale = [...apis, ...tbillRow].filter((r) => r.stale);
  const headline = otherStale.length
    ? 'Some sources delayed'
    : headStale
      ? 'Indexer behind'
      : 'On-chain data live';
  const tone = otherStale.length || headStale ? 'stale' : 'live';
  const names = otherStale.map((r) => r.label.replace(/ \(.*\)/, ''));
  const delayed = otherStale.length
    ? names.length > 1
      ? `${names[0]} and ${names.length - 1} more`
      : `${names[0]} is behind`
    : null;

  return (
    <DataStatusPanel
      headline={headline}
      tone={tone}
      updated={freshest ? `Updated ${stamp(freshest)}` : 'No updates yet'}
      // Site-wide: every chain with a tracked product or market, not the chains of the page shown.
      chains={`All tracked: ${chains.map(chainLabel).join(' · ')}`}
      chainsTitle={`Chains tracked across the site: ${chains.map(chainLabel).join(', ')}`}
      delayed={delayed}
      rows={[...heads, ...apis, ...tbillRow]}
    />
  );
}
