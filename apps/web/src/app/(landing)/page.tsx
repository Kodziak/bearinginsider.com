import type { Metadata } from 'next';
import { SOURCE_LABEL } from '@bearing/core';
import Link from 'next/link';
import { cache, Suspense } from 'react';
import { Footer } from '@/components/footer';
import { FeaturedCard, FeaturedDeckSkeleton } from '@/components/landing/featured-card';
import { FeaturedDeck } from '@/components/landing/featured-deck';
import { Ph } from '@/components/landing/placeholder';
import { LandingNav } from '@/components/landing/landing-nav';
import { TopProducts, TopProductsSkeleton, type TopRow } from '@/components/landing/top-products';
import { KpiStrip, KpiStripSkeleton } from '@/components/overview/kpi-strip';
import { PlayInView } from '@/components/play-in-view';
import { YieldScale, YieldScaleSkeleton } from '@/components/yield-scale';
import { getTbill } from '@/lib/benchmarks';
import { asOfLabel, isStale, oldest } from '@/lib/as-of';
import { getUniverse, TVL_FLOOR_USD, type VaultSummary } from '@/lib/data';
import { signed, CATEGORY_LABEL, pct, signedUsd, usd } from '@/lib/format';
import { HOUSE_STALE_MS, houseApyOf, NET_APY_METHOD_LABEL } from '@/lib/house-apy';
import { EXIT_LABEL } from '@/lib/filters';
import { productLogo } from '@/lib/logos';
import {
  categoryStats,
  featuredDeck,
  isMeasured,
  listedOf,
  topProducts,
  type CategoryStat,
} from '@/lib/overview';
import { PROVIDERS } from '@/lib/providers';
import { rankable } from '@/lib/rankable';
import { getCompound } from '@/lib/compound';
import { curvanceLending, getCurvance } from '@/lib/curvance';
import { pageMetadata } from '@/lib/seo';
import { getTerms } from '@/lib/terms';
import { getVaultDetail } from '@/lib/vault';

export const metadata: Metadata = pageMetadata({
  absoluteTitle: true,
  path: '/',
  title: 'BearingInsider: Tokenized yield, with the facts beside the number',
  description:
    'Free, read-only dashboard for tokenized yield: APY against 3-month T-bills, TVL, incentives, curators, lending markets, contracts and incidents.',
});

const BINS = 10;

/**
 * The products behind the category medians (categoryStats): ranked, measured TVL at or above the
 * floor, with a 30-day APY (house-apy.ts).
 */
const behindMedians = (u: { vaults: VaultSummary[] }) =>
  u.vaults
    .filter(isMeasured)
    .filter((v) => v.tvlUsd >= TVL_FLOOR_USD && rankable(v) && houseApyOf(v) !== null);

/** Product counts per 30-day APY bin, 0 to 12% in equal steps (the last bin takes everything above). */
function histogram(u: { vaults: VaultSummary[] }, key: string): number[] {
  const bins = Array.from({ length: BINS }, () => 0);
  for (const v of behindMedians(u)) {
    if (v.category !== key) continue;
    const apy = houseApyOf(v)!;
    const i = Math.max(0, Math.min(BINS - 1, Math.floor((apy * 100) / (12 / BINS))));
    bins[i]!++;
  }
  return bins;
}

function CategoryTile({ s, tbill, bins }: { s: CategoryStat; tbill: number; bins: number[] }) {
  const diff = (s.median - tbill) * 100;
  const up = diff > 0;
  const top = Math.max(...bins, 1);
  return (
    <li className="flex w-[260px] shrink-0 sm:w-auto sm:shrink">
      {/* Same link, count and TVL as the category rows on the Overview. The label comes first in
          the DOM (read before its figures); the count is drawn above it. */}
      <Link
        href={`/vaults?category=${encodeURIComponent(s.key)}`}
        className="flex w-full flex-col rounded-2xl bg-tile p-5 transition-transform duration-150 active:scale-[0.99]"
      >
        <span className="order-2 mt-4 text-[15px] text-ink">{s.label}</span>
        <span className="order-1 text-[13px] text-muted">
          {s.products !== s.count ? `${s.count} of ${s.products} products` : `${s.count} products`}
        </span>
        <span className="order-3 mt-1 flex items-baseline gap-2">
          <span className="text-[28px] leading-none font-medium tracking-[-0.02em] text-ink tabular-nums">
            {pct(s.median)}
          </span>
          <span
            className={`font-mono text-[12px] tabular-nums ${up ? 'text-accent' : 'text-muted'}`}
          >
            {signed(diff, 2, ' pp')}
          </span>
        </span>
        <div
          className="order-4 mt-4 flex h-10 items-end gap-1"
          role="img"
          aria-label={`Products by 30-day APY, 0 to 12 percent: ${bins.join(', ')}`}
        >
          {bins.map((n, i) => (
            <span
              key={i}
              className="flex-1 rounded-t-[2px] bg-s3"
              style={{ height: n ? `${Math.max(8, (n / top) * 100)}%` : 2 }}
            />
          ))}
        </div>
        <div className="order-5 mt-4 flex items-center justify-between border-t border-rule pt-3 text-[13px]">
          <span className="text-muted">TVL</span>
          <span className="font-mono text-ink tabular-nums">{usd(s.tvl)}</span>
        </div>
      </Link>
    </li>
  );
}

/** One load shared by every streamed block below; each waits only for what it draws. */
const load = cache(async () => {
  const [u, tbill] = await Promise.all([
    getUniverse(),
    getTbill()
      .catch(() => getTbill())
      .catch(() => null),
  ]);
  const terms = await getTerms(u).catch(() => null);
  const listed = listedOf(u);
  const scale = categoryStats(u);
  const tb = tbill?.apy ?? null;
  // The medians are only as fresh as the oldest 30-day window behind them.
  const drawn = new Set(scale.stats.map((s) => s.key));
  const scaleAsOf = oldest(
    ...behindMedians(u)
      .filter((v) => drawn.has(v.category))
      .map((v) => v.houseApy!.toT),
  );
  const deck = tb === null ? [] : featuredDeck(u, tb);
  return { u, tbill, terms, listed, scale, tb, scaleAsOf, deck };
});

const TAB_LABELS = ['Largest', 'Highest APY', 'Inflows'];

/**
 * Everything static (nav, headline, buttons, section titles) renders at once. Only the figures
 * stream, each block behind its own Suspense with a skeleton of the same box at every width.
 */
export default function Landing() {
  return (
    <div className="min-h-dvh bg-chrome">
      <section className="text-white">
        <div className="mx-auto w-full max-w-[1440px] px-4 sm:px-6 lg:px-10">
          <LandingNav />
          <div className="grid items-center gap-10 pt-10 pb-12 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-16 lg:pt-20 lg:pb-16">
            <div>
              <h1 className="hero-title text-[48px] leading-[0.98] font-medium tracking-[-0.04em] sm:text-[72px] xl:text-[84px]">
                Every yield,
                <br className="hidden sm:block" /> with its source.
              </h1>
              <p className="mt-6 max-w-[560px] text-[16px] leading-relaxed text-chrome-muted sm:text-[18px]">
                Net APY against the 3-month T-bill, TVL, flows, curators, contracts and incidents
                for every tokenized yield product we track. Read on-chain, each number with its
                as-of.
              </p>
              <Coverage />
              <div className="mt-8 flex flex-wrap gap-3">
                <Link
                  href="/vaults"
                  className="inline-flex h-12 items-center rounded-full bg-white px-6 text-[15px] font-medium text-ink transition-transform duration-150 active:scale-[0.96]"
                >
                  Browse all products
                </Link>
                <Link
                  href="/changes"
                  className="inline-flex h-12 items-center rounded-full border border-white/25 px-6 text-[15px] text-white transition-[translate,scale,border-color] duration-150 hover:border-white/50 active:scale-[0.96]"
                >
                  What changed this week
                </Link>
              </div>
            </div>
            <Suspense fallback={<FeaturedDeckSkeleton />}>
              <Featured />
            </Suspense>
          </div>
          <div className="pb-14 lg:pb-16">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6">
              <h2 className="text-[14px] text-white">
                Median 30-day APY by category, against the risk-free rate
              </h2>
              <Suspense
                fallback={
                  <p className="font-mono text-[12px]">
                    <Ph tone="dark">Median of 000 products above $100K · as of Dec 00, 0000</Ph>
                  </p>
                }
              >
                <ScaleMeta />
              </Suspense>
            </div>
            <Suspense
              fallback={
                <>
                  <div className="mt-4">
                    <YieldScaleSkeleton tone="dark" />
                  </div>
                  <p className="mt-3 text-[12px]">
                    <Ph tone="dark">{NOT_DRAWN_SAMPLE}</Ph>
                  </p>
                </>
              }
            >
              <ScaleBody />
            </Suspense>
          </div>
        </div>
      </section>

      <div className="rounded-[36px] bg-surface">
        <div className="mx-auto w-full max-w-[1440px] px-4 pt-10 sm:px-6 lg:px-10 lg:pt-14">
          <Suspense fallback={<KpiStripSkeleton />}>
            <Kpis />
          </Suspense>

          <section className="mt-16">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-[30px] leading-tight font-medium tracking-[-0.03em] sm:text-[36px]">
                  Where the yield comes from
                </h2>
                <p className="mt-1.5 text-[15px] text-muted">
                  Median 30-day APY of listed products by what pays it, beside the 3M T-bill.
                </p>
              </div>
              <Link
                href="/vaults?view=yield"
                className="text-[14px] font-medium text-ink hover:underline"
              >
                Yield breakdown
              </Link>
            </div>
            <Suspense fallback={<CategoryTilesSkeleton />}>
              <CategoryTiles />
            </Suspense>
          </section>

          <section className="mt-16 pb-16">
            <Suspense fallback={<TopProductsSkeleton labels={TAB_LABELS} />}>
              <Top />
            </Suspense>
          </section>
        </div>
      </div>
      <footer>
        <Suspense
          fallback={<div className="h-[877px] min-[1400px]:h-[614px] sm:h-[847px] lg:h-[647px]" />}
        >
          <Footer />
        </Suspense>
      </footer>
    </div>
  );
}

const list = (xs: string[]) =>
  xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;

/**
 * Sources not read today that a reader is likely to look for. Checked against the product list on
 * 15 Dec 2026. Drop a name when its provider lands in the registry.
 */
const NOT_COVERED = ['Jupiter Lend', 'Clearpool', 'Rysk', 'Concrete', 'Boros'];

/** What "every yield" covers today: providers from the registry, and what is not read. */
function Coverage() {
  const products = Object.entries(PROVIDERS)
    .filter(([k]) => k !== 'tydro' && k !== 'curvance')
    .map(([, p]) => p.name);
  return (
    <p className="mt-4 max-w-[560px] text-[14px] leading-relaxed text-chrome-faint">
      Covers products from {list(products)}, and the Aave v3 (Ethereum), SparkLend, Compound v3,{' '}
      {PROVIDERS.curvance.name} and {PROVIDERS.tydro.name} lending markets, and the fixed rates of
      Pendle principal tokens. Not covered: {list(NOT_COVERED)}.{' '}
      <Link href="/providers" className="text-chrome-muted underline-offset-2 hover:underline">
        Providers
      </Link>
    </p>
  );
}

const NOT_DRAWN_SAMPLE =
  'Not drawn (fewer than 3 products with a 30-day APY, or a mixed bucket): Other (0), Mixed (0).';

async function Featured() {
  const { u, deck, tb, terms } = await load();
  // Without a deck, keep the skeleton's box (hidden) so the page below does not jump up.
  if (!deck.length || tb === null)
    return (
      <div aria-hidden className="invisible">
        <FeaturedDeckSkeleton />
      </div>
    );
  // Holder counts are per product; a slow or failed one shows a dash rather than holding the deck.
  const holders = await Promise.all(
    deck.map((v) =>
      Promise.race([
        getVaultDetail(v.slug)
          .then((d) => d?.holders?.count ?? null)
          .catch(() => null),
        new Promise<null>((r) => setTimeout(() => r(null), 2500)),
      ]),
    ),
  );
  return (
    <PlayInView>
      <FeaturedDeck
        items={deck.map((v) => ({
          key: v.slug,
          name: v.name,
          category: CATEGORY_LABEL[v.category] ?? v.category,
          apy: pct(houseApyOf(v)),
        }))}
        cards={deck.map((v, i) => {
          // Dated by the older of the TVL read and the end of the 30-day window.
          const at = oldest(v.asOf, v.houseApy?.toT);
          return (
            <FeaturedCard
              key={v.slug}
              v={v}
              logo={productLogo(v)}
              tbill={tb}
              holders={holders[i] ?? null}
              exit={
                terms?.[v.slug] && terms[v.slug]!.exit !== 'unknown'
                  ? EXIT_LABEL[terms[v.slug]!.exit]
                  : null
              }
              source={SOURCE_LABEL[v.dataSource]}
              asOf={asOfLabel(at)}
              stale={isStale(at, u.now, HOUSE_STALE_MS)}
            />
          );
        })}
      />
    </PlayInView>
  );
}

async function ScaleMeta() {
  const { u, scale, tb, scaleAsOf } = await load();
  if (tb === null || !scale.stats.length) return null;
  const stale = isStale(scaleAsOf, u.now, HOUSE_STALE_MS);
  return (
    <p className={`font-mono text-[12px] ${stale ? 'text-stale' : 'text-chrome-faint'}`}>
      Median of {scale.products} products above {usd(TVL_FLOOR_USD)}
      {scaleAsOf ? ` · as of ${asOfLabel(scaleAsOf)}` : ''}
    </p>
  );
}

async function ScaleBody() {
  const { scale, tb } = await load();
  if (tb === null || !scale.stats.length)
    return (
      <div aria-hidden className="invisible mt-4">
        <YieldScaleSkeleton tone="dark" />
      </div>
    );
  return (
    <>
      <PlayInView className="mt-4">
        <YieldScale tone="dark" categories={scale.stats} tbill={tb} animate />
      </PlayInView>
      {scale.skipped.length ? (
        <p className="mt-3 text-[12px] text-chrome-faint">
          Not drawn (fewer than 3 products with a 30-day APY, or a mixed bucket):{' '}
          {scale.skipped.map((s) => `${s.label} (${s.count})`).join(', ')}.
        </p>
      ) : null}
    </>
  );
}

async function Kpis() {
  const [{ u, tb, tbill }, compound, curvance] = await Promise.all([
    load(),
    getCompound().catch(() => null),
    getCurvance().catch(() => null),
  ]);
  return (
    <PlayInView>
      <KpiStrip
        u={u}
        tbillApy={tb}
        tbillDate={tbill ? asOfLabel(tbill.date) : null}
        compound={compound}
        curvance={curvanceLending(curvance)}
        animate
      />
    </PlayInView>
  );
}

const TILES_CLASS =
  '-mx-4 mt-6 flex gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 xl:grid-cols-4';

async function CategoryTiles() {
  const { u, scale, tb } = await load();
  if (!scale.stats.length || tb === null) return null;
  return (
    <ul className={TILES_CLASS}>
      {scale.stats
        .toSorted((a, b) => b.tvl - a.tvl)
        .slice(0, 4)
        .map((s) => (
          <CategoryTile key={s.key} s={s} tbill={tb} bins={histogram(u, s.key)} />
        ))}
    </ul>
  );
}

function CategoryTilesSkeleton() {
  return (
    <ul className={TILES_CLASS} role="status" aria-busy="true" aria-label="Loading categories">
      {Array.from({ length: 4 }, (_, i) => (
        <li
          key={i}
          className="flex w-[260px] shrink-0 flex-col rounded-2xl bg-tile p-5 sm:w-auto sm:shrink"
        >
          <span className="text-[13px] text-muted">
            <Ph>00 products</Ph>
          </span>
          <span className="mt-4 text-[15px] text-ink">
            <Ph>Category</Ph>
          </span>
          <span className="mt-1 flex items-baseline gap-2">
            <span className="text-[28px] leading-none font-medium tracking-[-0.02em] tabular-nums">
              <Ph>0.00%</Ph>
            </span>
            <span className="font-mono text-[12px] tabular-nums">
              <Ph>+0.00 pp</Ph>
            </span>
          </span>
          <div className="mt-4 flex h-10 items-end gap-1" aria-hidden>
            {[40, 70, 100, 60, 30, 20, 10, 8, 8, 8].map((h, j) => (
              <span
                key={j}
                className="skeleton flex-1 rounded-t-[2px]"
                style={{ height: `${h}%` }}
              />
            ))}
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-rule pt-3 text-[13px]">
            <span className="text-muted">TVL</span>
            <span className="font-mono tabular-nums">
              <Ph>$000.0M</Ph>
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

async function Top() {
  const { u, listed, tb } = await load();
  const row = (v: VaultSummary): TopRow => ({
    slug: v.slug,
    name: v.name,
    sub: `${PROVIDERS[v.provider].name}${v.curator ? ` · ${v.curator}` : ''}`,
    logo: productLogo(v),
    category: CATEGORY_LABEL[v.category] ?? v.category,
    tvl: usd(v.tvlUsd),
    // The 30-day APY where there is one; else the provider's figure with its method, never
    // compared with the T-bill (as on the Vaults table).
    apy: pct(houseApyOf(v) ?? v.netApy),
    method:
      houseApyOf(v) === null && v.netApy !== null && v.netApyMethod
        ? NET_APY_METHOD_LABEL[v.netApyMethod]
        : null,
    spread: houseApyOf(v) !== null && tb !== null ? (houseApyOf(v)! - tb) * 100 : null,
    flows: v.netFlows30dUsd !== null ? signedUsd(v.netFlows30dUsd) : null,
    spark: v.spark,
  });
  const tabs = [
    { key: 'largest', label: TAB_LABELS[0]!, rows: topProducts(u, 'largest').map(row), empty: '' },
    { key: 'apy', label: TAB_LABELS[1]!, rows: topProducts(u, 'apy').map(row), empty: '' },
    {
      key: 'inflows',
      label: TAB_LABELS[2]!,
      rows: topProducts(u, 'inflows').map(row),
      empty: 'No product has positive 30-day net flows on record.',
    },
  ];
  return <TopProducts tabs={tabs} total={listed.length} />;
}
