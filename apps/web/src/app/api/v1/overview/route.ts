import type { OverviewDto } from '@bearing/core/api';
import { getUniverse } from '@/lib/data';
import {
  anchorLive,
  groupsBy,
  liveByProvider,
  totals,
  trackedTvl,
  tvlChange30d,
  tvlStack,
  type Group,
} from '@/lib/overview';
import { getTvlHistory, onchainDaily } from '@/lib/tvl-history';
import { guardQuery } from '@/lib/api/guards';
import { handle, isoDay, ok, options, parseQuery, round } from '@/lib/api/http';
import { overviewQuery } from '@/lib/api/schemas';
import { coingeckoPriced, gateUniverse, PROVIDER_SOURCE, tagsOf } from '@/lib/api/licensing';
import { allPublic, licenceMeta, type SourceKey } from '@bearing/core/api';
import type { TvlHistory } from '@/lib/tvl-history';

export const OPTIONS = options;

const group = (g: Group) => ({
  key: g.key,
  label: g.label,
  products: g.products,
  tvlUsd: round(g.tvl, 0),
  unmeasuredProducts: g.unmeasured,
  medianApy: round(g.medianApy, 6),
});

/** TVL history series by provider key, and the source behind each. */
const HISTORY_SOURCE: Partial<Record<keyof TvlHistory, SourceKey>> = {
  morpho: PROVIDER_SOURCE.morpho,
  // Amounts read on-chain, but past days are valued at the price each vault uses today, which can be
  // CoinGecko's or the provider's own: the series stay under the provider's API terms.
  accountable: 'accountable-api',
  lagoon: 'lagoon-api',
  euler: PROVIDER_SOURCE.euler,
  kamino: PROVIDER_SOURCE.kamino,
  upshift: PROVIDER_SOURCE.upshift,
  nest: PROVIDER_SOURCE.nest,
  ember: PROVIDER_SOURCE.ember,
};
const gatedKeys = (Object.keys(HISTORY_SOURCE) as (keyof TvlHistory)[]).filter(
  (k) => !allPublic([HISTORY_SOURCE[k]!]),
);
function licensedHistory(h: TvlHistory, keys: (keyof TvlHistory)[]): TvlHistory {
  const out = { ...h } as Record<string, unknown>;
  for (const k of keys) out[k] = [];
  return out as unknown as TvlHistory;
}

const ONCHAIN_KEYS = [
  'sky',
  'ethena',
  'spark',
  'maple',
  'fluid',
  'circle',
  'centrifuge',
  'curvance',
] as const;

const RANGE = { '90d': '90D', '1y': '1Y', all: 'All' } as const;

export function GET(req: Request) {
  return handle(req, 'standard', async () => {
    guardQuery(req);
    const q = parseQuery(overviewQuery, req);
    const raw = await getUniverse();
    // Totals, medians and groups are computed from what may be served: a product whose TVL or APY
    // is withheld is counted as a product, and left out of the sums.
    const u = gateUniverse(raw);
    const t = totals(u);
    const tracked = trackedTvl(u);
    const hist = q.history === 'none' ? null : licensedHistory(await getTvlHistory(raw), gatedKeys);
    if (hist && raw.onchain) {
      // The stored series include tokens priced by CoinGecko: rebuild these from the servable ones.
      const { snapshot } = raw.onchain;
      const products = snapshot.products.filter((p) => !coingeckoPriced(p));
      const daily = onchainDaily({
        onchain: { ...raw.onchain, snapshot: { ...snapshot, products } },
      });
      const live = liveByProvider(u);
      const today = Math.floor(u.now / 86_400_000) * 86_400_000;
      for (const k of ONCHAIN_KEYS) hist[k] = anchorLive(daily[k] ?? [], today, live[k]);
    }
    const stack = hist && q.history !== 'none' ? tvlStack(hist, RANGE[q.history], u.now) : null;
    const change = hist ? tvlChange30d(hist, u.now) : null;
    const data: OverviewDto = {
      trackedTvlUsd: round(tracked.total, 0),
      productsTvlUsd: round(tracked.products, 0),
      tydroSuppliedUsd: round(tracked.tydro, 0),
      products: t.products,
      listedProducts: t.listed,
      measuredProducts: t.measured,
      unmeasuredProducts: t.unmeasured,
      unmeasuredBy: {
        backfill: t.unmeasuredBy.backfill,
        noNav: t.unmeasuredBy.noNav,
        noPrice: t.unmeasuredBy.noPrice,
        withheld: u.vaults.filter((v) => tagsOf(v).withheld.includes('tvlUsd')).length,
      },
      medianApy: round(t.medianApy, 6),
      apyCount: t.apyCount,
      curators: t.curators,
      chains: t.chains,
      byProvider: groupsBy(u, 'providers').map(group),
      byCategory: groupsBy(u, 'categories').map(group),
      byChain: groupsBy(u, 'chains').map(group),
      tvlChange30d: change
        ? { change: round(change.change, 6), providers: change.providers }
        : null,
      tvlHistory:
        stack && q.history !== 'none'
          ? {
              range: q.history,
              unit: 'USD',
              note: 'Each provider is read at the same dates. A null value means the provider has no observation yet; it is not zero. Grid: daily for 90d, weekly for 1y, month starts for all.',
              dates: stack.t.map(isoDay),
              series: stack.series.map((s) => ({
                provider: s.key,
                label: s.label,
                firstObservationDate: isoDay(s.from),
                values: s.v.map((x) => round(x, 0)),
              })),
            }
          : null,
    };
    return ok(data, {
      source:
        'BearingInsider: aggregated from on-chain reads and the figures of sources that allow redistribution',
      ...licenceMeta(
        [],
        [
          ...u.vaults.flatMap((v) => tagsOf(v).gated),
          ...(hist ? gatedKeys.map((k) => HISTORY_SOURCE[k]!) : []),
        ],
      ),
      asOf: u.updatedAt,
      anchor: 'overview',
    });
  });
}
