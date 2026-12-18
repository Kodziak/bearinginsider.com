import 'server-only';
import { sql } from 'drizzle-orm';
import { PRODUCTS } from '@bearing/registry';
import {
  afterLastRebase,
  apy,
  monthlyReturns,
  periodicReturns,
  rateToIndex,
  dailyIndex,
  emberPriceMoved,
  paretoPriceMoved,
  concretePriceMoved,
  type Apy,
  type MonthReturn,
  type NavPoint,
  type PeriodicReturns,
} from '@bearing/core';
import { getUniverse, recordOnly } from './data';
import { getDb } from './db';
import { getVaultDetail, type VaultDetail } from './vault';

export interface ReturnsReady {
  status: 'ready';
  slug: string;
  name: string;
  /** Last NAV observation, epoch ms. All windows end here. */
  asOf: number;
  firstT: number;
  /** The series starts at our first reading, not at launch (data.ts recordOnly). */
  recordOnly: boolean;
  observations: number;
  /** Runs of UTC days without a NAV observation between the first and last one. */
  gapDays: number;
  periodic: PeriodicReturns;
  monthly: MonthReturn[];
  apy7: Apy | null;
  apy30: Apy | null;
  /** The share price did not change within the window, so there is no APY to state (Ember). */
  unchanged?: { d7: boolean; d30: boolean };
  /** SOFR compounded index over the same windows. Null when no SOFR snapshot exists. */
  benchmark: {
    label: string;
    periodic: PeriodicReturns;
    monthly: MonthReturn[];
    /** Latest SOFR effective date, epoch ms. */
    asOf: number;
    fetchedAt: number;
  } | null;
  source: string;
  /** What is being measured: "NAV" for Midas, "share price" for vaults. */
  measure: 'NAV' | 'share price';
  /** Earns in USD, so SOFR is a meaningful yardstick. */
  usd: boolean;
  /** Set when the series is not one point per day (Morpho's long history): the stored sampling. */
  sampling: VaultDetail['priceSampling'];
  /** Time of the last NAV feed re-denomination; history before it is excluded. Null if none. */
  rebasedAt: number | null;
}

export type ReturnsResult =
  | ReturnsReady
  | { status: 'backfilling'; progress: number }
  | { status: 'unavailable'; reason: string };

interface SofrPayload {
  refRates?: { effectiveDate?: string; percentRate?: number }[];
}

/** Every stored SOFR snapshot merged by effective date, newest snapshot wins (revisions). */
async function loadSofr(): Promise<{
  rates: { t: number; rate: number }[];
  fetchedAt: number;
} | null> {
  const rows = (await getDb().execute(sql`
    select payload, fetched_at from api_snapshots
    where source = 'benchmark:sofr' order by fetched_at asc`)) as unknown as {
    payload: SofrPayload;
    fetched_at: Date;
  }[];
  if (rows.length === 0) return null;
  const byDate = new Map<string, number>();
  for (const r of rows) {
    for (const x of r.payload.refRates ?? []) {
      if (typeof x.effectiveDate === 'string' && typeof x.percentRate === 'number') {
        byDate.set(x.effectiveDate, x.percentRate / 100);
      }
    }
  }
  const rates = [...byDate].map(([d, rate]) => ({ t: Date.parse(`${d}T00:00:00Z`), rate }));
  return { rates, fetchedAt: new Date(rows.at(-1)!.fetched_at).getTime() };
}

/**
 * Return analytics for one product from its price series: the Midas NAV feed, an Accountable or
 * Avant share price, or the Morpho vault share price from the API. On-chain series are gated on
 * coverage in getVaultDetail (an empty series while the history is still being read). SOFR is the
 * benchmark only for USD products.
 */
export async function getReturns(slug: string, loaded?: VaultDetail): Promise<ReturnsResult> {
  const universe = await getUniverse();
  const summary = universe.vaults.find((v) => v.slug === slug);
  if (!summary) return { status: 'unavailable', reason: 'Unknown product.' };
  const isMidas = summary.provider === 'midas';
  if (isMidas && !summary.coverage.complete)
    return { status: 'backfilling', progress: summary.coverage.progress };

  const detail = loaded ?? (await getVaultDetail(slug));
  if (!detail) return { status: 'unavailable', reason: 'Unknown product.' };
  if (detail.priceSeries.length === 0 && !detail.summary.coverage.complete)
    return { status: 'backfilling', progress: detail.summary.coverage.progress };
  const measure = isMidas ? 'NAV' : 'share price';
  const raw: NavPoint[] = detail.priceSeries.map((p) => ({ t: p.day, nav: p.v }));
  // A >50% one-step move is a feed re-denomination for Midas; vault share prices are not rebased.
  const { series, rebasedAt } = isMidas ? afterLastRebase(raw) : { series: raw, rebasedAt: null };
  if (series.length < 2) {
    return {
      status: 'unavailable',
      reason: `Fewer than two daily ${measure} observations so far.`,
    };
  }

  const { points, gaps } = dailyIndex(series);
  const asOf = points.at(-1)!.t;
  const product = PRODUCTS.find((p) => p.slug === slug);

  const sofr = summary.denomination === 'USD' ? await loadSofr() : null;
  const fullIndex = sofr ? rateToIndex(sofr.rates) : [];
  // Start the benchmark at the product's inception (latest SOFR date on or before it), so the
  // since-inception rows compare the same span.
  const startT = fullIndex.findLast((p) => p.t <= points[0]!.t)?.t ?? fullIndex[0]?.t ?? 0;
  const index = fullIndex.filter((p) => p.t >= startT);
  // SOFR is published the next business day, so its newest rate is often a few days behind the
  // product's last observation (4 days after a weekend), past the 3-day end tolerance: every SOFR
  // cell came out empty. Its windows end on its own newest rate instead, and the card says so.
  const benchEnd = index.length ? Math.min(asOf, index.at(-1)!.t) : asOf;
  const benchmark =
    sofr && index.length > 1
      ? {
          label: 'SOFR',
          periodic: periodicReturns(index, benchEnd),
          monthly: monthlyReturns(index, benchEnd),
          asOf: index.at(-1)!.t,
          fetchedAt: sofr.fetchedAt,
        }
      : null;

  return {
    status: 'ready',
    slug,
    name: product?.name ?? summary.name,
    recordOnly: recordOnly(summary),
    asOf,
    firstT: points[0]!.t,
    observations: points.length,
    // Before the daily part of a stitched series the gaps are the sampling, not missing days.
    gapDays: gaps
      .filter(
        (g) =>
          detail.dailyFrom === null ||
          detail.priceSampling.length === 0 ||
          g.from >= detail.dailyFrom,
      )
      .reduce((n, g) => n + g.days, 0),
    sampling: detail.priceSampling,
    // A series sampled weekly or monthly cannot hit a calendar date within 3 days: allow a week
    // before the target, the actual window dates are shown with every figure.
    periodic: periodicReturns(series, asOf, detail.priceSampling.length ? 7 : undefined),
    monthly: monthlyReturns(series, asOf),
    // Where the headline windows were computed from the product's series, show those very
    // observations: the card and the headline are then one number.
    apy7:
      summary.apyWindows?.spans?.d7 !== undefined ? summary.apyWindows.spans.d7 : apy(series, 7),
    apy30:
      summary.apyWindows?.spans?.d30 !== undefined ? summary.apyWindows.spans.d30 : apy(series, 30),
    ...(summary.pareto
      ? {
          unchanged: {
            d7: !paretoPriceMoved(summary.pareto.history, 7),
            d30: !paretoPriceMoved(summary.pareto.history, 30),
          },
        }
      : {}),
    ...(summary.royco
      ? {
          unchanged: {
            d7: !paretoPriceMoved(summary.royco.history, 7),
            d30: !paretoPriceMoved(summary.royco.history, 30),
          },
        }
      : {}),
    ...(summary.concrete
      ? {
          unchanged: {
            d7: !concretePriceMoved(summary.concrete.history, 7),
            d30: !concretePriceMoved(summary.concrete.history, 30),
          },
        }
      : {}),
    ...(summary.ember
      ? {
          unchanged: {
            d7: !emberPriceMoved(summary.ember.history, 7),
            d30: !emberPriceMoved(summary.ember.history, 30),
          },
        }
      : {}),
    benchmark,
    source: detail.priceSource,
    measure,
    usd: summary.denomination === 'USD',
    rebasedAt,
  };
}
