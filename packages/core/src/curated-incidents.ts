import { z } from 'zod';

/**
 * Curated incidents: events documented by public sources, each fetched and checked.
 * Only confirmed events belong here. Self-reported claims are labelled "as stated by".
 */
const CuratedIncident = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  /** UTC date, YYYY-MM-DD. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Set when the date is inferred from the source rather than stated. */
  dateNote: z.string().optional(),
  title: z.string().min(1),
  summary: z.string().min(1),
  impact: z.string().min(1),
  status: z.string().min(1),
  sources: z.array(z.object({ label: z.string(), url: z.url() })).min(1),
  verifiedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Tracked products the source names. */
  productSlugs: z.array(z.string()),
  /** Curators the source names. `match` is compared case-insensitively with the vault curator. */
  curators: z.array(
    z.object({
      name: z.string(),
      match: z.array(z.string()),
      /** Set when the source states the curator had no exposure. */
      note: z.string().optional(),
    }),
  ),
  /** Morpho vaults the source names, by exact name and chain. */
  morphoVaults: z.array(z.object({ name: z.string(), chainId: z.number(), slug: z.string() })),
  /** Providers this incident is listed under in the provider filter. */
  providers: z.array(z.enum(['midas', 'accountable', 'morpho'])),
});
export type CuratedIncident = z.infer<typeof CuratedIncident>;

const VERIFIED = '2026-12-04';

export const CURATED_INCIDENTS: readonly CuratedIncident[] = z.array(CuratedIncident).parse([
  {
    id: 'stream-finance-xusd',
    date: '2025-11-04',
    title: 'Stream Finance halts deposits and withdrawals after a $93M loss',
    summary:
      'Stream Finance halted deposits and withdrawals after an external fund manager disclosed a loss of $93 million. Its xUSD token traded as low as about $0.50 shortly after (PeckShield). Stream xUSD, xBTC and xETH were also used as collateral on lending venues.',
    impact:
      'Reported fund loss of $93M. Analyst Yields and More estimated $285M of lender exposure, excluding indirect exposure; this is an estimate, as reported by The Block. Per-venue losses are not stated here.',
    status:
      'Stream retained outside counsel to investigate. Some parties were reported to be hiring attorneys for a possible bankruptcy process (DL News, Nov 11, 2025).',
    sources: [
      {
        label: 'The Block: Analysts map $285M in potential exposure',
        url: 'https://www.theblock.co/amp/post/377491/analysts-map-285m-in-potential-exposure-across-defi-after-stream-finances-93m-loss',
      },
      {
        label: 'DL News: How the Stream Finance debacle affected the rest of DeFi',
        url: 'https://dlnews.com/articles/defi/how-the-stream-finance-debacle-affected-the-rest-of-defi/',
      },
    ],
    verifiedAt: VERIFIED,
    productSlugs: [],
    curators: [],
    morphoVaults: [],
    providers: [],
  },
  {
    id: 'elixir-deusd-sunset',
    date: '2025-11-06',
    title: 'Elixir sunsets deUSD after the Stream Finance loss',
    summary:
      'Elixir disabled deUSD minting and redemption and announced a sunset. Stream held about 90% of the deUSD supply (about $75M). Elixir reported processing redemptions for 80% of deUSD holders.',
    impact:
      'Not quantified as a loss by the source. Elixir stated it planned 1:1 USDC redemption for remaining holders.',
    status:
      'As of Nov 6, 2025, a claims portal for 1:1 USDC redemption was being set up, a stated plan and not a completed step. Final completion is not verified.',
    sources: [
      {
        label: 'The Block: Elixir sunsets deUSD',
        url: 'https://www.theblock.co/post/377961/elixir-sunsets-deusd-synthetic-stablecoin-following-stream-finance-unwinding-aims-for-full-redemptions',
      },
    ],
    verifiedAt: VERIFIED,
    productSlugs: [],
    curators: [],
    morphoVaults: [],
    providers: [],
  },
  {
    id: 'resolv-usr-exploit',
    date: '2026-03-22',
    title: 'Resolv USR exploit leaves bad debt in Morpho vaults',
    summary:
      "A compromised signing key was used to mint about 80 million unbacked USR, which fell to about $0.025 on Curve within 17 minutes. Morpho markets priced USR and wstUSR with hardcoded oracles at about $1, and curator-managed vaults supplied USDC into them. Per Morpho's co-founder, about 15 vaults with more than $10,000 of liquidity were affected.",
    impact:
      'About $6.2M of USDC was allocated into the affected markets, about 96% of it from Gauntlet vaults (Rekt). About $6.2M of Morpho vault bad debt is reported by Rekt and Oak Research. 9summits reported about $41,000 of residual bad debt. kpk states its Ethereum funds recovered with zero depositor loss (as stated by kpk, per DL News). Sentora states it had no exposure (as stated by Sentora).',
    status:
      'Resolv paused functions, revoked the compromised role and committed to cover pre-exploit USR positions 1:1 (as stated by Resolv). Re7 Labs opened a 223,000 USDC compensation pool (The Defiant). Gauntlet opened a payout of about 4.37M USDC (per source coverage).',
    sources: [
      { label: 'Rekt: Resolv Labs', url: 'https://rekt.news/resolv-labs-rekt' },
      {
        label: 'The Block: Resolv USR depegs',
        url: 'https://www.theblock.co/news/defi/2026-03-22-resolvs-usr-stablecoin-depegs-after-attacker-mints-80-million-unbacked-tokens-extracts-roughly-25-million-394582',
      },
      {
        label: 'Cointelegraph: Resolv says no assets lost as partners respond',
        url: 'https://cointelegraph.com/news/resolv-says-no-assets-lost-as-defi-partners-respond-to-usr-depeg',
      },
      {
        label: 'Oak Research: the Resolv USR hack',
        url: 'https://oakresearch.io/en/analyses/investigations/the-resolv-usr-hack-curators-face-their-responsibilities',
      },
      {
        label: 'DL News: kpk declares zero loss to depositors',
        url: 'https://www.dlnews.com/articles/defi/kpk-declares-zero-loss-to-depositors-after-resolv-stablecoin-collapse/',
      },
      {
        label: 'The Defiant: Re7 Labs compensation pool',
        url: 'https://thedefiant.io/news/defi/re7-labs-223k-usdc-compensation-pool-usr-exploit-victims',
      },
      {
        label: 'Sentora: Resolv incident report (Sentora statement)',
        url: 'https://sentora.com/market-events/resolv-incident-report',
      },
    ],
    verifiedAt: VERIFIED,
    productSlugs: [],
    curators: [
      { name: 'Gauntlet', match: ['Gauntlet'] },
      { name: 'Re7 Labs', match: ['Re7 Labs', 'RE7 Labs'] },
      { name: 'kpk', match: ['kpk', 'KPK'] },
      { name: '9summits', match: ['9summits', '9Summits'] },
      { name: 'MEV Capital', match: ['MEV Capital'] },
      { name: 'Sentora', match: ['Sentora'], note: 'states it had no exposure' },
    ],
    morphoVaults: [
      {
        name: 'Gauntlet USDC Core',
        chainId: 1,
        slug: 'morpho-1-0x8eb67a509616cd6a7c1b3c8c21d48ff57df3d458',
      },
      {
        name: 'Gauntlet USDC Frontier',
        chainId: 1,
        slug: 'morpho-1-0x9a1d6bd5b8642c41f25e0958129b85f8e1176f3e',
      },
    ],
    providers: ['morpho'],
  },
  {
    id: 'altura-main-street',
    date: '2026-06-20',
    dateNote: 'Inferred: The Block, dated Jun 21, 2026, says msUSD fell "on Saturday".',
    title: 'Altura winds down its vault after Main Street msUSD depegs',
    summary:
      'Accountable terminated its service agreement with Main Street, and msUSD fell by more than 70% (PeckShield: as much as 85%). Altura announced an orderly wind-down of its vault.',
    impact:
      'Altura reported over 8.5M USDT of instant redemptions in 24 hours. Altura states it has no direct exposure to Main Street (as stated by Altura). No loss figure is given in the source.',
    status:
      'Wind-down in progress as of Jun 21, 2026. Some positions in exchange, private credit and RWA strategies may take longer to redeem. Later status is not verified.',
    sources: [
      {
        label: 'The Block: Altura winds down stablecoin vault',
        url: 'https://www.theblock.co/amp/post/405477/altura-winds-down-stablecoin-vault',
      },
      {
        label: 'crypto.news: Main Street defends msUSD backing',
        url: 'https://crypto.news/mainstreet-defends-msusd-backing-after-85-price-drop/',
      },
    ],
    verifiedAt: VERIFIED,
    productSlugs: [],
    curators: [],
    morphoVaults: [],
    providers: ['accountable'],
  },
  {
    id: 'midas-mev-capital-manager-change',
    date: '2026-02-25',
    title: 'Midas replaces MEV Capital as strategy manager for mMEV and mevBTC',
    summary:
      'Midas ended its relationship with MEV Capital and appointed RockawayX as strategy manager for mMEV and mevBTC. Midas stated that pending redemptions were processed at the latest verified price.',
    impact:
      'Midas product-level loss is not stated. The Block cites a third-party report of direct losses above $10M for MEV Capital.',
    status: 'Manager change completed, per the source.',
    sources: [
      {
        label: 'The Block: MEV Capital AUM falls 80%',
        url: 'https://www.theblock.co/post/391443/mev-capital-aum-collapses-80-four-months-belem-absorbs-team',
      },
    ],
    verifiedAt: VERIFIED,
    productSlugs: ['midas-mmev', 'midas-mevbtc'],
    curators: [],
    morphoVaults: [],
    providers: ['midas'],
  },
]);

export const curatedIncidentsForProduct = (slug: string) =>
  CURATED_INCIDENTS.filter(
    (i) => i.productSlugs.includes(slug) || i.morphoVaults.some((v) => v.slug === slug),
  );

/** Incidents that name this vault's curator but not the vault itself. */
export const curatedIncidentsForCurator = (curator: string | null | undefined, slug: string) => {
  if (!curator) return [];
  const c = curator.toLowerCase();
  return CURATED_INCIDENTS.filter(
    (i) =>
      !curatedIncidentsForProduct(slug).includes(i) &&
      i.curators.some((x) => x.match.some((m) => m.toLowerCase() === c)),
  ).map((i) => ({
    incident: i,
    note: i.curators.find((x) => x.match.some((m) => m.toLowerCase() === c))?.note,
  }));
};
