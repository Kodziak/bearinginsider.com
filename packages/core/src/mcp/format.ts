/**
 * Plain-text summaries of tool results for the model. Pure functions of `{ data, meta }` (the
 * API envelope), so the remote server and a stdio package print the same text.
 *
 * Rules: rates are printed as percentages (structuredContent keeps fractions and the header
 * says so), null prints as "unknown", every answer ends with its source and as-of, and lists
 * say how many of the total are shown.
 */

export interface Envelope<D = unknown> {
  data: D;
  meta: {
    source?: string;
    asOf?: string | null;
    generatedAt?: string;
    docs?: string;
    attribution?: string[];
    withheld?: string[];
    total?: number;
    limit?: number;
    offset?: number;
    [k: string]: unknown;
  };
}

const SITE = 'https://bearinginsider.com';
const UNKNOWN = 'unknown';

export const CHAIN_NAME: Record<number, string> = {
  1: 'Ethereum',
  42161: 'Arbitrum',
  143: 'Monad',
  57073: 'Ink',
};
export const chainName = (id: number | null | undefined) =>
  id === null || id === undefined ? UNKNOWN : (CHAIN_NAME[id] ?? `chain ${id}`);

type Num = number | null | undefined;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** 0.0642 to "6.42%". */
export const pct = (v: Num, digits = 2) => (isNum(v) ? `${(v * 100).toFixed(digits)}%` : UNKNOWN);

/** 1234567 to "$1.23M". */
export function usd(v: Num): string {
  if (!isNum(v)) return UNKNOWN;
  const a = Math.abs(v);
  const s = v < 0 ? '-' : '';
  if (a >= 1e9) return `${s}$${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `${s}$${(a / 1e3).toFixed(1)}K`;
  return `${s}$${a.toFixed(0)}`;
}

const text = (v: unknown) => (v === null || v === undefined || v === '' ? UNKNOWN : String(v));
const day = (v: string | null | undefined) => (v ? v.slice(0, 10) : UNKNOWN);
const cell = (v: unknown) => text(v).replace(/\|/g, '/').replace(/\s+/g, ' ');

export function table(head: string[], rows: unknown[][]): string {
  if (!rows.length) return '(no rows)';
  return [
    `| ${head.join(' | ')} |`,
    `| ${head.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`),
  ].join('\n');
}

/** "showing 20 of 137" and a hint when there is more. */
function showing(shown: number, meta: Envelope['meta']): string {
  const total = meta.total ?? shown;
  const offset = meta.offset ?? 0;
  const base = `Showing ${shown} of ${total}${offset ? ` (from offset ${offset})` : ''}.`;
  return offset + shown < total
    ? `${base} ${total - offset - shown} more: raise offset to ${offset + shown} to see them.`
    : base;
}

const NOTE =
  'Percentages here are rates as fractions times 100; structuredContent keeps fractions (0.0642 is 6.42%). "unknown" means null: not stated by the source, not zero.';

function footer(meta: Envelope['meta'], link?: string): string {
  return [
    '',
    `Source: ${text(meta.source)}`,
    `As of: ${text(meta.asOf)}${meta.generatedAt ? ` (generated ${meta.generatedAt})` : ''}`,
    ...(link ? [`Page: ${link}`] : []),
    ...(meta.withheld?.length
      ? [
          `Left out of this response (the source's licence does not allow redistribution yet): ${meta.withheld.join(', ')}. Those values are null: unknown here, not zero.`,
        ]
      : []),
    ...(meta.attribution?.length ? ['Attribution:', ...meta.attribution.map((a) => `- ${a}`)] : []),
    'Facts only, not investment advice.',
  ].join('\n');
}

// The envelope is read defensively: any field may be null, or absent when a builder withholds it.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
const arr = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);

// --- per tool ---

function vaultsTable(rows: Row[]): string {
  return table(
    ['Name', 'Slug', 'Provider', 'Category', 'Chains', 'TVL', 'Net APY', 'Total APY', 'Flows 30d'],
    rows.map((v) => [
      v.name,
      v.slug,
      v.provider,
      v.category,
      arr(v.chains).length ? (v.chains as number[]).map(chainName).join(', ') : UNKNOWN,
      v.tvlUsd === null && v.tvlGap ? `unknown (${v.tvlGap})` : usd(v.tvlUsd),
      pct(v.netApy),
      v.totalApy === null || v.totalApy === undefined ? 'not measured' : pct(v.totalApy),
      usd(v.netFlows30dUsd),
    ]),
  );
}

function listVaults(e: Envelope): string {
  const rows = arr(e.data);
  return [
    `Tracked vaults. ${showing(rows.length, e.meta)}`,
    NOTE,
    'Net APY: how it is measured differs by product (see apySource in structuredContent). Total APY adds the incentives counted in it.',
    '',
    vaultsTable(rows),
    footer(e.meta, `${SITE}/vaults`),
  ].join('\n');
}

function vaultLines(v: Row): string[] {
  const out: string[] = [];
  out.push(`${text(v.name)} (${text(v.slug)})`);
  out.push(
    `Provider ${text(v.provider)}, curator ${text(v.curator)}, category ${text(v.category)}, denomination ${text(v.denomination)}, chains ${arr(v.chains).length ? (v.chains as unknown as number[]).map(chainName).join(', ') : UNKNOWN}.`,
  );
  out.push(`Page: ${text(v.url)}`);
  out.push(
    `TVL ${v.tvlUsd === null && v.tvlGap ? `unknown (${v.tvlGap})` : usd(v.tvlUsd)}; net flows 30d ${usd(v.netFlows30dUsd)}; capacity used ${pct(v.capacityUsed, 1)}.`,
  );
  out.push(
    `Net APY ${pct(v.netApy)} (${text(v.apySource)}); base ${pct(v.baseApy)}; incentives ${v.incentivesTracked === false ? 'not tracked' : pct(v.incentivesRate)}; total ${v.totalApy === null || v.totalApy === undefined ? 'not measured' : pct(v.totalApy)}.`,
  );
  if (v.yieldBasis?.basis) out.push(`Yield basis: ${v.yieldBasis.basis}`);
  for (const i of arr(v.incentives).slice(0, 8)) {
    out.push(
      `  - Incentive ${text(i.name)} (${text(i.form)}): ${i.rate === null && i.amount ? text(i.amount) : pct(i.rate)} ${text(i.unit)}${i.inTotal ? ', counted in total' : ', not counted in total'}${i.note ? `. ${i.note}` : ''}`,
    );
  }
  if (v.price) {
    out.push(
      `Price series: ${text(v.price.label)}, 30-day change ${pct(v.price.change30d)}, ${text(v.price.points)} daily points (${text(v.price.source)}).`,
    );
  }
  if (v.holders) {
    out.push(
      `Holders ${text(v.holders.count)}; top 10 hold ${pct(v.holders.top10Share, 1)}, largest ${pct(v.holders.largestShare, 1)}.`,
    );
  }
  if (v.liveSince) out.push(`Live since ${day(v.liveSince)}.`);
  if (v.access) {
    const a = v.access;
    out.push(
      `Access: ${text(a.note)} Provider site ${text(a.providerUrl)}${a.deposits ? `; deposits ${a.deposits}` : ''}${a.performanceFee !== null && a.performanceFee !== undefined ? `; performance fee ${pct(a.performanceFee)}` : ''}${a.maturesAt ? `; matures ${day(a.maturesAt)}` : ''}.`,
    );
  }
  if (v.morpho) {
    const m = v.morpho;
    out.push(
      `Morpho vault ${text(m.version)}: performance fee ${pct(m.performanceFee)}, APY 7d ${pct(m.apy?.d7)}, 30d ${pct(m.apy?.d30)}, ${arr(m.allocations).length} allocations.`,
    );
    for (const al of arr(m.allocations).slice(0, 5)) {
      out.push(
        `  - ${text(al.collateralSymbol)} / ${text(al.loanSymbol)}: ${pct(al.share, 1)} of assets`,
      );
    }
  }
  const contracts = arr(v.contracts);
  if (contracts.length) {
    out.push(
      `Contracts (${contracts.length}): ${contracts
        .slice(0, 6)
        .map((c) => `${text(c.role)} ${text(c.chain)} ${text(c.address)}`)
        .join('; ')}${contracts.length > 6 ? '; more in structuredContent' : ''}.`,
    );
  }
  return out;
}

function getVault(e: Envelope): string {
  const v = (e.data ?? {}) as Row;
  return [NOTE, '', ...vaultLines(v), footer(e.meta, text(v.url))].join('\n');
}

function compareVaults(e: Envelope): string {
  const rows = arr(e.data);
  return [
    `Comparison of ${rows.length} products, in the order asked. Facts side by side; this is not a ranking.`,
    NOTE,
    '',
    vaultsTable(rows),
    '',
    ...rows.flatMap((v) => vaultLines(v).concat('')),
    footer(e.meta),
  ].join('\n');
}

const MAX_POINTS_SHOWN = 12;
function sample<T>(items: T[], n: number): T[] {
  if (items.length <= n) return items;
  const out: T[] = [];
  for (let i = 0; i < n; i++) out.push(items[Math.round((i * (items.length - 1)) / (n - 1))]!);
  return out;
}

function history(e: Envelope): string {
  const pts = arr(e.data) as { date: string; value: number }[];
  const m = e.meta;
  const lines = [
    `${text(m.slug)} ${text(m.metric)} history, ${text(m.from)} to ${text(m.to)}. Status ${text(m.status)}. Unit: ${text(m.unit)}.`,
    text(m.description),
  ];
  if (m.note) lines.push(`Note: ${m.note}`);
  if (pts.length) {
    const vals = pts.map((p) => p.value);
    lines.push(
      `${pts.length} daily points. First ${pts[0]!.date}: ${pts[0]!.value}. Last ${pts.at(-1)!.date}: ${pts.at(-1)!.value}. Min ${Math.min(...vals)}, max ${Math.max(...vals)}.`,
      `Evenly spaced sample of ${Math.min(pts.length, MAX_POINTS_SHOWN)} (full series in structuredContent):`,
      table(
        ['Date', 'Value'],
        sample(pts, MAX_POINTS_SHOWN).map((p) => [p.date, p.value]),
      ),
    );
  } else lines.push('No points in this window.');
  return [...lines, footer(m, `${SITE}/vaults/${text(m.slug)}`)].join('\n');
}

function win(label: string, w: Row | null | undefined): string[] {
  return w ? [label, pct(w.cumulativeReturn), `${w.from} to ${w.to}`] : [label, UNKNOWN, ''];
}

function returns(e: Envelope): string {
  const r = (e.data ?? {}) as Row;
  const head = `Returns of ${text(r.name ?? r.slug)}.`;
  if (r.status === 'backfilling') {
    return [
      head,
      `Status: backfilling. The indexer has read ${pct(r.backfillProgress, 1)} of the history; returns appear when it is done.`,
      footer(e.meta, `${SITE}/vaults/${text(r.slug)}`),
    ].join('\n');
  }
  if (r.status !== 'ready') {
    return [
      head,
      `Status: unavailable. ${text(r.reason)}`,
      footer(e.meta, `${SITE}/vaults/${text(r.slug)}`),
    ].join('\n');
  }
  const p = r.periodic ?? {};
  const rows = [
    win('1 month', p.oneMonth),
    win('3 months', p.threeMonth),
    win('Year to date', p.ytd),
    win('1 year', p.oneYear),
    win('Since inception', p.sinceInception),
  ];
  const b = r.benchmark?.periodic;
  return [
    head,
    NOTE,
    `Measure: ${text(r.measure)}; source ${text(r.source)}. ${text(r.observations)} daily observations from ${day(r.firstObservationDate)} to ${day(r.asOfDate)}${r.gapDays ? `, ${r.gapDays} gap days` : ''}.`,
    `APY 7d ${pct(r.apy7d?.apy)}; APY 30d ${pct(r.apy30d?.apy)}; since inception annualised ${pct(p.sinceInceptionAnnualised)}.`,
    '',
    table(['Window', 'Cumulative return', 'Dates'], rows),
    ...(b
      ? [
          '',
          `${text(r.benchmark.label)} over the same windows: 1 month ${pct(b.oneMonth?.cumulativeReturn)}, 3 months ${pct(b.threeMonth?.cumulativeReturn)}, 1 year ${pct(b.oneYear?.cumulativeReturn)}.`,
        ]
      : []),
    `Monthly returns: ${arr(r.monthly).length} months in structuredContent.`,
    'Past returns are facts about the past.',
    footer(e.meta, `${SITE}/vaults/${text(r.slug)}`),
  ].join('\n');
}

function marketName(m: Row): string {
  return m.protocol === 'morpho'
    ? `${text(m.collateral?.symbol)} / ${text(m.loan?.symbol)}`
    : m.protocol === 'compound'
      ? `${text(m.base?.symbol)} (${text(m.name)})`
      : m.protocol === 'euler'
        ? text(m.name)
        : m.protocol === 'curvance'
          ? text(m.market)
          : `${text(m.asset?.symbol)} reserve`;
}

function listMarkets(e: Envelope): string {
  const rows = arr(e.data);
  return [
    `Lending markets (Morpho, Tydro, Aave, Spark, Compound, Euler, Curvance). ${showing(rows.length, e.meta)}`,
    NOTE,
    '',
    table(
      [
        'Market',
        'Id',
        'Protocol',
        'Chain',
        'Supplied',
        'Borrowed',
        'Utilization',
        'Supply APY',
        'Borrow APY',
      ],
      rows.map((m) => [
        marketName(m),
        m.id,
        m.protocol,
        m.chain,
        usd(m.supplyUsd),
        usd(m.borrowUsd),
        pct(m.utilization, 1),
        pct(m.supplyApy),
        pct(m.borrowApy),
      ]),
    ),
    footer(e.meta, `${SITE}/markets`),
  ].join('\n');
}

function getMarket(e: Envelope): string {
  const m = (e.data ?? {}) as Row;
  const lines = [
    NOTE,
    '',
    `${marketName(m)} (${text(m.protocol)}, ${text(m.chain)})`,
    `Id ${text(m.id)}. Page: ${text(m.url)}`,
    `Supplied ${usd(m.supplyUsd)}; borrowed ${usd(m.borrowUsd)}; liquidity ${usd(m.liquidityUsd)}; utilization ${pct(m.utilization, 1)}.`,
    `Supply APY ${pct(m.supplyApy)} (without incentives); borrow APY ${pct(m.borrowApy)}.`,
  ];
  if (m.protocol === 'morpho') {
    lines.push(
      `LLTV ${pct(m.lltv, 1)}; oracle ${text(m.oracle)}; IRM ${text(m.irm)} (${text(m.irmKind)}); fee ${pct(m.fee)}; borrow APY at 90% utilization ${pct(m.borrowApyAtTarget)}.`,
      `Collateral ${text(m.collateral?.symbol)} ${text(m.collateral?.address)}; loan ${text(m.loan?.symbol)} ${text(m.loan?.address)}.`,
    );
  } else if (m.protocol === 'compound') {
    lines.push(
      `Collaterals ${arr(m.collaterals)
        .map((c) => `${text(c.symbol)} (borrow factor ${pct(c.borrowCollateralFactor, 1)})`)
        .join(', ')}.`,
    );
  } else if (m.protocol === 'euler') {
    lines.push(
      `Asset ${text((m.asset as Row | undefined)?.symbol)}; highest borrow LTV ${pct(m.maxBorrowLtv, 1)}; collaterals ${arr(m.collateralSymbols).join(', ')}.`,
    );
  } else if (m.protocol === 'curvance') {
    lines.push(
      `State ${text(m.state)}; max LTV ${pct(m.maxLtv, 1)}; liquidation LTV ${pct(m.liquidationLtv, 1)}; interest fee ${pct(m.interestFee, 1)}.`,
    );
  } else {
    lines.push(
      `LTV ${pct(m.ltv, 1)}; liquidation threshold ${pct(m.liquidationThreshold, 1)}; liquidation bonus ${pct(m.liquidationBonus, 1)}; reserve factor ${pct(m.reserveFactor, 1)}.`,
      `Supply cap ${text(m.supplyCap)}; borrow cap ${text(m.borrowCap)}; flags ${Object.entries(
        m.flags ?? {},
      )
        .map(([k, v]) => `${k}=${v}`)
        .join(', ')}.`,
    );
  }
  return [...lines, footer(e.meta, text(m.url))].join('\n');
}

function listEvents(e: Envelope): string {
  const rows = arr(e.data);
  return [
    `Events detected on tracked products (automatic detectors: a signal to check, not a verified incident). ${showing(rows.length, e.meta)}`,
    '',
    table(
      ['Time', 'Category', 'Kind', 'Vault', 'Chain', 'Title'],
      rows.map((r) => [
        text(r.at).slice(0, 16),
        r.category,
        r.kind,
        r.productSlug,
        r.chain,
        r.title,
      ]),
    ),
    footer(e.meta, `${SITE}/incidents`),
  ].join('\n');
}

function listIncidents(e: Envelope): string {
  const rows = arr(e.data);
  const body = rows.map((i) =>
    [
      `${day(i.date)}: ${text(i.title)} (status ${text(i.status)}, verified ${day(i.verifiedOn)})`,
      `  ${text(i.summary)}`,
      `  Impact: ${text(i.impact)}`,
      `  Products: ${arr(i.productSlugs).length ? (i.productSlugs as unknown as string[]).join(', ') : 'none named'}. Sources: ${arr(
        i.sources,
      )
        .map((s) => `${s.label} ${s.url}`)
        .join('; ')}`,
    ].join('\n'),
  );
  return [
    `Documented incidents, from public sources. ${showing(rows.length, e.meta)}`,
    '',
    ...body,
    footer(e.meta, `${SITE}/incidents`),
  ].join('\n');
}

function groupTable(rows: Row[]): string {
  return table(
    ['Group', 'Products', 'TVL', 'Unmeasured', 'Median APY'],
    rows.map((g) => [g.label, g.products, usd(g.tvlUsd), g.unmeasuredProducts, pct(g.medianApy)]),
  );
}

function overview(e: Envelope): string {
  const o = (e.data ?? {}) as Row;
  return [
    NOTE,
    '',
    `Tracked TVL ${usd(o.trackedTvlUsd)} (products ${usd(o.productsTvlUsd)}, Tydro supplied ${usd(o.tydroSuppliedUsd)}).`,
    `${text(o.products)} tracked products, ${text(o.listedProducts)} above the TVL floor, ${text(o.measuredProducts)} with known TVL, ${text(o.unmeasuredProducts)} unmeasured. ${text(o.curators)} curators.`,
    `Median net APY ${pct(o.medianApy)} over ${text(o.apyCount)} products with an APY. 30-day TVL change ${o.tvlChange30d ? pct(o.tvlChange30d.change, 1) : UNKNOWN}.`,
    '',
    'By provider',
    groupTable(arr(o.byProvider)),
    '',
    'By category',
    groupTable(arr(o.byCategory)),
    '',
    'By chain',
    groupTable(arr(o.byChain)),
    ...(o.tvlHistory
      ? [
          '',
          `TVL history ${o.tvlHistory.range}: ${arr(o.tvlHistory.dates).length} dates in structuredContent.`,
        ]
      : []),
    footer(e.meta, `${SITE}/overview`),
  ].join('\n');
}

function benchmarks(e: Envelope): string {
  const d = (e.data ?? {}) as Row;
  const t = d.tbill?.latest;
  const s = d.sofr?.latest;
  const c = t?.curve ?? {};
  return [
    NOTE,
    '',
    t
      ? `3-month T-bill (13-week) on ${day(t.date)}: coupon yield ${pct(t.couponYield)}, APY if rolled ${pct(t.apy)}. Curve: 4w ${pct(c.w4)}, 8w ${pct(c.w8)}, 13w ${pct(c.w13)}, 26w ${pct(c.w26)}, 52w ${pct(c.w52)}.`
      : '3-month T-bill: unknown.',
    s ? `SOFR on ${day(s.date)}: ${pct(s.rate)}.` : 'SOFR: unknown.',
    ...(d.tbill?.series || d.sofr?.series
      ? [
          `Daily series in structuredContent: ${arr(d.tbill?.series).length} T-bill points, ${arr(d.sofr?.series).length} SOFR points.`,
        ]
      : []),
    footer(e.meta, `${SITE}/overview`),
  ].join('\n');
}

function searchText(e: Envelope): string {
  const rows = arr(e.data);
  const q = text(e.meta.query);
  return [
    rows.length
      ? `Search "${q}": ${showing(rows.length, e.meta)}`
      : `Search "${q}": no matches. Try a shorter name, a token symbol or an address.`,
    ...(rows.length
      ? [
          '',
          table(
            ['Kind', 'Name', 'Id', 'Page'],
            rows.map((r) => [r.kind, r.name, r.id, r.url]),
          ),
        ]
      : []),
    footer(e.meta),
  ].join('\n');
}

const FORMATTERS: Record<string, (e: Envelope) => string> = {
  search: searchText,
  list_vaults: listVaults,
  get_vault: getVault,
  get_vault_history: history,
  get_vault_returns: returns,
  compare_vaults: compareVaults,
  list_markets: listMarkets,
  get_market: getMarket,
  list_events: listEvents,
  list_incidents: listIncidents,
  get_overview: overview,
  get_benchmarks: benchmarks,
};

/** The text answer for a tool result. Falls back to compact JSON for an unknown tool. */
export function formatToolText(tool: string, result: Envelope): string {
  const f = FORMATTERS[tool];
  return f ? f(result) : JSON.stringify(result);
}
