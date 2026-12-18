import { CURATED_INCIDENTS } from '@bearing/core';
import { getAave, getReserve, tydroStats } from './aave';
import { getTbill } from './benchmarks';
import { getChanges, topTvlMoves } from './changes';
import { fixedRateRows } from './fixed-rates';
import { getPendleSnapshot, trackedByAddress } from './fixed-rates.server';
import { getUniverse } from './data';
import { getEventCounts } from './events';
import { CHAIN_SHORT, chainLabel, pct, signedUsd, usd } from './format';
import { getLeverageData } from './leverage';
import { getMarket, getMorpho } from './morpho';
import { ogAsOf, ogCard, ogProduct, type OgStat } from './og';
import { totals } from './overview';
import { PAGE_HEADS } from './page-heads';
import { isProvider, PROVIDER_ORDER, PROVIDERS, providerStats } from './providers';
import { fmtApy } from '@/components/markets/format';

/** Vault TVL (lending-market supply excluded), vaults and products listed and the 3-month T-bill: the landing KPIs, for page cards. */
export async function coreStats(): Promise<{ stats: OgStat[]; source: string }> {
  const [u, tbill] = await Promise.all([getUniverse(), getTbill().catch(() => null)]);
  const t = totals(u);
  return {
    stats: [
      { label: 'Vault TVL', value: usd(t.tvl) },
      { label: 'Vaults & products listed', value: String(t.listed) },
      {
        label: 'Median 30-day APY',
        value: t.houseMedianApy === null ? '—' : pct(t.houseMedianApy),
      },
      ...(tbill ? [{ label: '3M T-bill', value: pct(tbill.apy) }] : []),
    ],
    source: `On-chain and provider APIs · as of ${ogAsOf(u.updatedAt)}`,
  };
}

export async function homeOg() {
  const s = await coreStats().catch(() => null);
  return ogCard({
    title: 'Every yield,',
    accent: 'with its',
    tail: 'source.',
    stats: s?.stats,
    source: s?.source,
  });
}

/** Any builder that throws still returns the home card, so a share image never 500s. */
async function safe(build: () => Promise<Response>): Promise<Response> {
  try {
    return await build();
  } catch {
    return homeOg();
  }
}

/** The OG fonts are Latin subsets: swap glyphs they lack (USD₮0) for their plain letters. */
const latin = (t: string) => t.replaceAll('₮', 'T');

const dash = (v: number | null | undefined, f: (n: number) => string = (n) => pct(n)) =>
  v === null || v === undefined ? '—' : f(v);

async function withCore(
  title: string,
  opts: { accent?: string; subtitle?: string; pick?: string[] },
) {
  const c = await coreStats();
  const stats = opts.pick ? c.stats.filter((x) => opts.pick!.includes(x.label)) : c.stats;
  return ogCard({ title, accent: opts.accent, subtitle: opts.subtitle, stats, source: c.source });
}

export const overviewOg = () => safe(() => withCore('Overview', { accent: 'of tokenized yield' }));

export const vaultsOg = () =>
  safe(() =>
    withCore('Vaults', {
      subtitle: 'Every tracked product, sorted by TVL',
      pick: ['Vaults & products listed', 'Vault TVL', 'Median 30-day APY'],
    }),
  );

export const marketsOg = () =>
  safe(async () => {
    const [data, aave] = await Promise.all([getMorpho(), getAave()]);
    if (!data && !aave) return homeOg();
    const live = (data?.markets ?? []).filter((m) => m.supplyAssets > 0 && !m.small);
    const supplied = live.reduce((s, m) => s + (m.supplyUsd ?? 0), 0);
    const ts = aave ? tydroStats(aave) : null;
    return ogCard({
      title: 'Lending markets',
      accent: 'where the yield is lent',
      stats: [
        { label: 'Morpho markets', value: data ? String(live.length) : '—' },
        { label: 'Tydro reserves', value: ts ? String(ts.listed) : '—' },
        { label: 'Supplied in Morpho markets', value: data ? usd(supplied) : '—' },
      ],
      source: `Morpho Blue, on-chain · as of ${ogAsOf(data?.snapshotAt ?? aave?.snapshotAt)}`,
    });
  });

export const changesOg = () =>
  safe(async () => {
    const u = await getUniverse();
    const c = await getChanges(u);
    const top = topTvlMoves(c, 30)[0];
    const mv = top?.d30;
    return ogCard({
      title: 'Changes',
      stats: [
        { label: `New products, ${c.newWindowDays} days`, value: String(c.newProducts.length) },
        { label: 'Largest 30-day TVL move', value: mv ? signedUsd(mv.abs) : '—' },
        { label: 'APY moves tracked', value: String(c.apy.length) },
      ],
      subtitle: 'New products and the largest moves in TVL and APY, ordered by size of change',
      source: `On-chain and provider APIs · as of ${ogAsOf(new Date(c.now).toISOString())}`,
    });
  });

export const providersOg = () =>
  safe(async () => {
    const [u, aave] = await Promise.all([getUniverse(), getAave().catch(() => null)]);
    const shown = PROVIDER_ORDER.filter(
      (id) =>
        (id !== 'tydro' || aave) && (id === 'tydro' || u.vaults.some((v) => v.provider === id)),
    );
    const t = await coreStats();
    return ogCard({
      title: 'Providers',
      accent: 'and what they publish',
      stats: [
        { label: 'Providers', value: String(shown.length) },
        ...t.stats.filter((x) => x.label === 'Vaults & products listed' || x.label === 'Vault TVL'),
      ],
      source: t.source,
    });
  });

export const providerOg = (slug: string) =>
  safe(async () => {
    if (!isProvider(slug)) return homeOg();
    const p = PROVIDERS[slug];
    const [u, aave] = await Promise.all([getUniverse(), slug === 'tydro' ? getAave() : null]);
    const s = providerStats(u, slug);
    const ts = aave ? tydroStats(aave) : null;
    if (ts) s.chains = ts.chains;
    if (!ts && !u.vaults.some((v) => v.provider === slug)) return homeOg();
    const chains = s.chains.map((c) => CHAIN_SHORT[c] ?? chainLabel(c)).join(', ') || '—';
    const asOf = ogAsOf(ts ? aave?.snapshotAt : u.updatedAt);
    if (ts) {
      return ogProduct({
        kicker: p.role,
        name: p.name,
        headline: { label: 'Supplied, all reserves', value: usd(ts.suppliedUsd) },
        rows: [
          { k: 'Borrowed', v: usd(ts.borrowedUsd) },
          { k: 'Reserves', v: `${ts.listed} of ${ts.reserves}` },
          { k: 'Chains', v: chains },
        ],
        source: `On-chain, block ${ts.blockNumber} · as of ${asOf}`,
      });
    }
    const backfilling = s.backfill < 1;
    return ogProduct({
      kicker: p.role,
      name: p.name,
      headline: backfilling
        ? { label: 'Median 30-day APY', value: dash(s.houseMedianApy), note: 'listed products' }
        : { label: 'Vault TVL', value: usd(s.tvl), note: 'products with known TVL' },
      rows: [
        { k: 'Vaults & products listed', v: `${s.listed} of ${s.products}` },
        backfilling
          ? { k: 'TVL backfill', v: pct(s.backfill, 0) }
          : { k: 'Median 30-day APY', v: dash(s.houseMedianApy) },
        slug !== 'midas' && s.curators.length
          ? { k: 'Curators', v: String(s.curators.length) }
          : { k: 'Chains', v: chains },
      ],
      source: `On-chain and provider APIs · as of ${asOf}`,
    });
  });

export const leveragedOg = () =>
  safe(async () => {
    const d = await getLeverageData();
    const n = (p: string) => String(d.rows.filter((r) => r.protocol === p).length);
    return ogCard({
      title: 'Leveraged yield',
      accent: 'the arithmetic of a loop',
      subtitle: 'The arithmetic of a loop at the leverage you pick, not advice to open one.',
      stats: [
        { label: 'Markets listed', value: String(d.rows.length) },
        { label: 'Morpho', value: n('morpho') },
        { label: 'Tydro', value: n('tydro') },
        { label: 'Euler', value: n('euler') },
      ],
      source: `Morpho Blue, on-chain, Euler API · as of ${ogAsOf(d.morphoAsOf ?? d.tydroAsOf ?? d.eulerAsOf)}`,
    });
  });

export const incidentsOg = () =>
  safe(async () => {
    const [u, counts] = await Promise.all([getUniverse(), getEventCounts().catch(() => null)]);
    const latest = CURATED_INCIDENTS.map((i) => i.date)
      .toSorted()
      .at(-1);
    return ogCard({
      title: 'Incidents',
      subtitle:
        'NAV and share price drops, pauses and configuration changes. We record what happened; we do not rate it.',
      stats: [
        { label: 'Documented incidents', value: String(CURATED_INCIDENTS.length) },
        { label: 'Detected incidents', value: counts ? String(counts.incident) : '—' },
        {
          label: 'Latest documented',
          value: latest
            ? new Date(`${latest}T00:00:00Z`).toLocaleDateString('en-GB', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
                timeZone: 'UTC',
              })
            : '—',
        },
      ],
      source: `Public sources, on-chain and API snapshots · as of ${ogAsOf(new Date(u.now).toISOString())}`,
    });
  });

export const morphoMarketOg = (id: string) =>
  safe(async () => {
    const found = await getMarket(id);
    if (!found) return homeOg();
    const { market: m, data } = found;
    return ogProduct({
      kicker: `Morpho market · ${chainLabel(m.chainId)} · ${pct(m.lltv, 1)} LLTV`,
      name: latin(`${m.collateral.symbol}/${m.loan.symbol}`),
      sub: latin(`Lends ${m.loan.symbol} against ${m.collateral.symbol} collateral`),
      headline: {
        label: 'Supply APY',
        value: m.small ? '—' : dash(m.supplyApy),
      },
      rows: [
        { k: 'Borrow APY', v: m.small ? '—' : dash(m.borrowApy) },
        { k: 'Utilization', v: dash(m.utilization, (n) => pct(n, 1)) },
        { k: 'Supplied', v: usd(m.supplyUsd) },
      ],
      source: `Morpho Blue, on-chain · as of ${ogAsOf(data.snapshotAt)}`,
    });
  });

/** A reserve card for any Aave-style pool: Tydro, Aave v3 on Ethereum or SparkLend. */
export const reserveOg = (id: string) =>
  safe(async () => {
    const hit = await getReserve(id);
    if (!hit) return homeOg();
    const { data, reserve: r } = hit;
    const tydro = r.platform === 'tydro';
    // Tydro keeps the snapshot time; other pools are dated by the block they were read at.
    const at = tydro ? data.snapshotAt : new Date(data.market.blockTimestamp * 1000).toISOString();
    return ogProduct({
      kicker: `${tydro ? `${data.name} reserve` : data.name} · ${chainLabel(r.chainId)} · Aave v3`,
      name: latin(`${r.symbol} reserve`),
      headline: {
        label: 'Supply APY',
        value: r.small ? '—' : fmtApy(r.supplyApy),
      },
      rows: [
        { k: 'Borrow APY', v: r.small ? '—' : fmtApy(r.borrowApy) },
        { k: 'Utilization', v: pct(r.utilization, 1) },
        { k: 'Supplied', v: usd(r.totalSuppliedUsd) },
      ],
      source: `On-chain, block ${data.market.blockNumber} · as of ${ogAsOf(at)}`,
    });
  });

/** A card with the page's heading and what it holds, for pages without a headline number. */
export const plainOg = (title: string, subtitle: string) => ogCard({ title, subtitle });

export const routesOg = () => plainOg(PAGE_HEADS.routes.title, PAGE_HEADS.routes.subtitle);

export const fixedRatesOg = () =>
  safe(async () => {
    const [found, u, tbill] = await Promise.all([
      getPendleSnapshot(),
      getUniverse(),
      getTbill().catch(() => null),
    ]);
    if (!found) return plainOg(PAGE_HEADS.fixedRates.title, PAGE_HEADS.fixedRates.subtitle);
    const rows = fixedRateRows(found.snapshot, tbill, trackedByAddress(u.vaults));
    return ogCard({
      title: PAGE_HEADS.fixedRates.title,
      subtitle: 'Pendle principal tokens: the rate to expiry at the last trade price',
      stats: [
        { label: 'Principal tokens listed', value: String(rows.length) },
        ...(tbill ? [{ label: '3M T-bill', value: pct(tbill.apy) }] : []),
      ],
      source: `Pendle markets, on-chain · as of ${ogAsOf(found.fetchedAt)}`,
    });
  });
