import { getTbill, tbillIsStale } from '@/lib/benchmarks';
import { getUniverse } from '@/lib/data';
import { chainLabel } from '@/lib/format';
import { DataStatusPanel, type SourceRow } from './data-status-panel';

const MIN = 60_000;
const HOUR = 60 * MIN;
/** Indexer heads move every few minutes. */
const HEAD_STALE_MS = 15 * MIN;
/** Snapshot sources run hourly: three hours old means a missed run. */
const API_STALE_MS = 3 * HOUR;
// Nest runs every 6 hours: stale once a run is missed.
const NEST_STALE_MS = 13 * HOUR;
/** Morpho snapshots are read less often. */
const MORPHO_STALE_MS = 6 * HOUR;

/** Same size as the loaded block, so the sidebar and sheet do not shift while it streams in. */
export function DataStatusFallback() {
  return <div className="h-[96px] rounded-xl border border-chrome-rule" aria-hidden />;
}

const stamp = (iso: string | number) => {
  const d = new Date(iso);
  const month = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
  return `${month} ${d.getUTCDate()}, ${d.toISOString().slice(11, 16)} UTC`;
};

function age(ms: number): string {
  const min = Math.round(ms / MIN);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

/** Per-source freshness and a status headline, in the sidebar and the menu sheet. */
export async function DataStatus() {
  const [u, tbill] = await Promise.all([getUniverse(), getTbill().catch(() => null)]);
  const chains = [
    ...new Set([
      ...u.vaults.flatMap((v) => v.chains),
      ...(u.aave?.snapshot.markets.map((m) => m.chainId) ?? []),
    ]),
  ];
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
    ...timed('Accountable API', u.accountableFetchedAt, API_STALE_MS, 'note'),
    // The time of the Morpho snapshot. If the payload says it was read on-chain, only the time is shown.
    ...timed('Morpho', u.morphoFetchedAt, MORPHO_STALE_MS, 'note'),
    ...timed('Lagoon API', u.lagoon?.fetchedAt, API_STALE_MS),
    ...timed('Euler API', u.euler?.fetchedAt, API_STALE_MS),
    ...timed('Kamino API', u.kamino?.fetchedAt, API_STALE_MS),
    ...timed('Upshift API', u.upshift?.fetchedAt, API_STALE_MS),
    ...timed('Nest API', u.nest?.fetchedAt, NEST_STALE_MS),
    ...timed('Atoma', u.atoma?.fetchedAt, API_STALE_MS),
    ...timed('Tydro and Avant', u.aave?.fetchedAt, API_STALE_MS),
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
      chains={chains.map(chainLabel).join(' · ')}
      chainsTitle={chains.map(chainLabel).join(', ')}
      delayed={delayed}
      rows={[...heads, ...apis, ...tbillRow]}
    />
  );
}
