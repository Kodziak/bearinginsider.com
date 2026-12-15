import { z } from 'zod';
import { PROVIDER_IDS } from './api/common';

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
  /**
   * Why the incident is listed on a product page, by product slug, in the sources' own terms,
   * where the title does not already say so. Keys must be in productSlugs.
   */
  productReasons: z.record(z.string(), z.string()).optional(),
  /** Curators the source names. `match` is compared case-insensitively with the vault curator. */
  curators: z.array(
    z.object({
      /**
       * The registry's display name (`resolveCurator` in @bearing/registry), not the source's
       * spelling: /vaults?curator= and the incidents curator filter compare it exactly.
       */
      name: z.string(),
      match: z.array(z.string()),
      /** Set when the source states the curator had no exposure. */
      note: z.string().optional(),
    }),
  ),
  /** Morpho vaults the source names, by exact name and chain. */
  morphoVaults: z.array(z.object({ name: z.string(), chainId: z.number(), slug: z.string() })),
  /** Providers this incident is listed under in the provider filter. */
  providers: z.array(z.enum(PROVIDER_IDS)),
});
export type CuratedIncident = z.infer<typeof CuratedIncident>;

const VERIFIED = '2026-12-14';

export const CURATED_INCIDENTS: readonly CuratedIncident[] = z.array(CuratedIncident).parse([
  {
    id: 'stream-finance-xusd',
    date: '2025-11-04',
    title: 'Stream Finance halts deposits and withdrawals after a $93M loss',
    summary:
      "Stream Finance suspended deposits and withdrawals after an external fund manager overseeing Stream funds disclosed a loss of about $93 million (as stated by Stream). Stream's xUSD, xBTC and xETH were rehypothecated across lending protocols including Euler, Silo, Morpho and Sonic. By Nov 6, 2025, xUSD was trading below $0.20 (The Block).",
    impact:
      'Analysts at YieldsAndMore estimated about $285M of Stream-related debt, excluding indirect exposure, with TelosC ($123.6M), Elixir ($68M) and MEV Capital ($25.4M) the largest linked curators; this is an estimate, as reported by The Block. MEV Capital stated its Arbitrum USDC vault on Morpho realised a loss of about 600K USDC of the remaining 5M USDC when it removed the Stream xUSD/USDC market (as stated by MEV Capital). Hyperithm stated Stream held about $75M of leveraged mHYPER positions, that mHYPER holders remained unaffected, and that Stream had fully unwound the position by Nov 5, 2025 (as stated by Hyperithm). Gauntlet states its vaults had no positions in Stream/xUSD or other impacted assets and suffered no losses (as stated by Gauntlet). Total depositor losses are not stated.',
    status:
      "Stream's co-founders, suing as Stream Trading Corp., sued the external manager in December 2025, alleging the $93M was used to cover personal losses (an allegation, per DL News). In May 2026 Stream said its goal was to consolidate, liquidate and distribute assets, and in June 2026 it began collecting claim information, stating that the form does not establish any claim (as stated by Stream). Recovery amounts are not stated.",
    sources: [
      {
        label: 'The Block: Analysts map $285M in potential exposure',
        url: 'https://www.theblock.co/amp/post/377491/analysts-map-285m-in-potential-exposure-across-defi-after-stream-finances-93m-loss',
      },
      {
        label: 'The Block: Elixir sunsets deUSD',
        url: 'https://www.theblock.co/post/377961/elixir-sunsets-deusd-synthetic-stablecoin-following-stream-finance-unwinding-aims-for-full-redemptions',
      },
      {
        label: 'DL News: Stream Finance founders sue business partner',
        url: 'https://www.dlnews.com/articles/defi/stream-finance-founders-sue-partner-over-alleged-93m-loss/',
      },
      {
        label: 'Stream on X: deposits and withdrawals suspended (Nov 4, 2025)',
        url: 'https://x.com/StreamDefi/status/1985556360507822093',
      },
      {
        label: 'Stream on X: plan to consolidate, liquidate and distribute assets (May 11, 2026)',
        url: 'https://x.com/StreamDefi/status/2053826155505992169',
      },
      {
        label: 'Stream on X: claim information form (Jun 29, 2026)',
        url: 'https://x.com/StreamDefi/status/2071584168480297364',
      },
      {
        label: 'MEV Capital on X: Arbitrum USDC vault update (Nov 13, 2025)',
        url: 'https://x.com/MEVCapital/status/1989048013893812549',
      },
      {
        label: "Hyperithm on X: Stream's position in mHYPER (Nov 4, 2025)",
        url: 'https://x.com/hyperithm/status/1985572273240302023',
      },
      {
        label: 'Hyperithm on X: Stream unwound its mHYPER position (Nov 5, 2025)',
        url: 'https://x.com/hyperithm/status/1986155199367684454',
      },
      {
        label: 'Gauntlet: market report, liquidity stress period of November 2025',
        url: 'https://www.gauntlet.xyz/resources/market-report-liquidity-stress-period-nov-2025',
      },
    ],
    verifiedAt: VERIFIED,
    productSlugs: ['midas-mhyper'],
    productReasons: {
      'midas-mhyper':
        'Listed here because Hyperithm, which manages mHYPER, stated that Stream held about $75M of leveraged mHYPER positions, that mHYPER holders remained unaffected, and that Stream had fully unwound the position by Nov 5, 2025 (as stated by Hyperithm). No loss to mHYPER is stated.',
    },
    curators: [
      { name: 'MEV Capital', match: ['MEV Capital'] },
      { name: 'RE7 Labs', match: ['Re7 Labs', 'RE7 Labs'] },
      { name: 'Hyperithm', match: ['Hyperithm'], note: 'states mHYPER holders were unaffected' },
      { name: 'Gauntlet', match: ['Gauntlet'], note: 'states it had no exposure' },
    ],
    morphoVaults: [],
    providers: ['morpho', 'midas'],
  },
  {
    id: 'elixir-deusd-sunset',
    date: '2025-11-06',
    title: 'Elixir sunsets deUSD after the Stream Finance loss',
    summary:
      'Elixir disabled deUSD minting and redemption and announced a sunset. It had lent $68 million to Stream Finance, and Stream held about 90% of the deUSD supply (about $75M). Elixir reported processing redemptions for 80% of deUSD holders (The Block).',
    impact:
      "MEV Capital stated that removing the Elixir sdeUSD/USDC market from its Ethereum USDC vault on Morpho, listed here as Usual Boosted USDC, realised bad debt of nearly 3.6% of the vault's TVL at the time (as stated by MEV Capital). Euler stated users of its Frontier Elixir USDT vault on Plasma would receive about 80% recovery (as stated by Euler). Re7 Labs disclosed $12.75M of exposure to sdeUSD and deUSD collateral across four Euler and Morpho markets (Protos).",
    status:
      "On Mar 17, 2026, Elixir opened a portal, for a limited time, where lenders affected by Stream's open borrow positions can recover USDC (as stated by Elixir). Bankless reports Elixir committed to about 80% recovery for users who lent against deUSD and sdeUSD on Euler and Morpho markets, paid pro rata to those who accept a settlement releasing claims against Elixir, Euler and certain curators.",
    sources: [
      {
        label: 'The Block: Elixir sunsets deUSD',
        url: 'https://www.theblock.co/post/377961/elixir-sunsets-deusd-synthetic-stablecoin-following-stream-finance-unwinding-aims-for-full-redemptions',
      },
      {
        label: 'MEV Capital on X: Ethereum USDC vault update (Nov 12, 2025)',
        url: 'https://x.com/MEVCapital/status/1988581694476071222',
      },
      {
        label: 'Elixir on X: lender recovery portal (Mar 17, 2026)',
        url: 'https://x.com/elixir/status/2033922212986597612',
      },
      {
        label: 'Euler on X: Frontier Elixir USDT vault recovery (Mar 17, 2026)',
        url: 'https://x.com/eulerfinance/status/2033933256736051355',
      },
      {
        label: 'Bankless: Elixir launches USDC recovery portal for lenders',
        url: 'https://www.bankless.com/read/news/elixir-launches-usdc-recovery-portal-for-lenders-impacted-by-stream-insolvency',
      },
      {
        label: 'Protos: Stream Finance meltdown, winners and losers (Nov 6, 2025)',
        url: 'https://protos.com/stream-finance-meltdown-winners-and-losers-in-defi-risk-curator-reckoning/',
      },
    ],
    verifiedAt: VERIFIED,
    productSlugs: [],
    curators: [
      { name: 'MEV Capital', match: ['MEV Capital'] },
      {
        name: 'RE7 Labs',
        match: ['Re7 Labs', 'RE7 Labs'],
        note: 'states its mRe7YIELD and mRe7BTC strategies were unaffected',
      },
    ],
    morphoVaults: [
      {
        name: 'Usual Boosted USDC',
        chainId: 1,
        slug: 'morpho-1-0xd63070114470f685b75b74d60eec7c1113d33a3d',
      },
    ],
    providers: ['morpho', 'euler'],
  },
  {
    id: 'resolv-usr-exploit',
    date: '2026-03-22',
    title: 'Resolv USR exploit leaves bad debt in Morpho vaults',
    summary:
      "A compromised key was used to mint about 80 million unbacked USR, which fell to about $0.025 on Curve within 17 minutes of the first mint. Morpho markets valued USR and wstUSR collateral with hardcoded oracles at $1, and curator-managed vaults supplied USDC into them. Per Morpho's co-founder, about 15 of the roughly 500 Morpho vaults with more than $10,000 in deposits had more than $10,000 of exposure to the affected markets.",
    impact:
      'About $6.2M of USDC from Morpho vaults flowed into the affected markets after the exploit, about 96% of it from Gauntlet vaults (Rekt); Oak Research counts it as bad debt. 9Summits reported about $41,000 of residual bad debt. KPK states its Ethereum funds recovered with zero depositor loss (as stated by KPK, per DL News). Sentora states it had no exposure (as stated by Sentora). Midas confirmed mAPOLLO redeemed its USR position in full (per Rekt).',
    status:
      'Resolv paused all protocol functions and revoked the compromised role (The Block, Rekt). Its recovery plan paid 1 USDC per pre-exploit USR and states that recovery for USDC and USDT supplied to lending markets runs through the protocol or curator; the recovery portal closed on Sep 27, 2026 (as stated by Resolv). Gauntlet and Resolv agreed compensation on Jun 4, 2026, opening more than 4.37M USDC of claims for affected Gauntlet vault users, and Re7 Labs opened a 223,000 USDC pool for users of its Re7 USDC Base and Re7 USDC Core Mainnet vaults (The Defiant).',
    sources: [
      { label: 'Rekt: Resolv Labs', url: 'https://rekt.news/resolv-labs-rekt' },
      {
        label: 'The Block: Resolv USR depegs',
        url: 'https://www.theblock.co/news/defi/2026-03-22-resolvs-usr-stablecoin-depegs-after-attacker-mints-80-million-unbacked-tokens-extracts-roughly-25-million-394582',
      },
      {
        label: 'Oak Research: the Resolv USR hack',
        url: 'https://oakresearch.io/en/analyses/investigations/the-resolv-usr-hack-curators-face-their-responsibilities',
      },
      {
        label: 'Paul Frambot (Morpho) on X: affected vaults (Mar 22, 2026)',
        url: 'https://x.com/PaulFrambot/status/2035822674728083906',
      },
      {
        label: 'DL News: kpk declares zero loss to depositors',
        url: 'https://www.dlnews.com/articles/defi/kpk-declares-zero-loss-to-depositors-after-resolv-stablecoin-collapse/',
      },
      {
        label: 'Sentora: Resolv incident report (Sentora statement)',
        url: 'https://sentora.com/market-events/resolv-incident-report',
      },
      { label: 'Resolv: Path forward', url: 'https://resolv.xyz/blog/resolv-path-forward' },
      {
        label: 'Resolv Foundation: Q3 2026 report',
        url: 'https://resolv.xyz/blog/resolv-foundation-q3-2026-report',
      },
      {
        label: 'The Defiant: Re7 Labs compensation pool',
        url: 'https://thedefiant.io/news/defi/re7-labs-223k-usdc-compensation-pool-usr-exploit-victims',
      },
    ],
    verifiedAt: VERIFIED,
    productSlugs: ['midas-mapollo'],
    productReasons: {
      'midas-mapollo':
        'Listed here because mAPOLLO held USR; Midas confirmed mAPOLLO redeemed its USR position in full (per Rekt). No loss to mAPOLLO is stated.',
    },
    curators: [
      { name: 'Gauntlet', match: ['Gauntlet'] },
      { name: 'RE7 Labs', match: ['Re7 Labs', 'RE7 Labs'] },
      { name: 'KPK', match: ['kpk', 'KPK'] },
      { name: '9Summits', match: ['9summits', '9Summits'] },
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
    providers: ['morpho', 'midas'],
  },
  {
    id: 'altura-main-street',
    date: '2026-06-20',
    title: 'Altura winds down its vault after Main Street msUSD depegs',
    summary:
      "On Jun 20, 2026, Accountable terminated its service agreement with Main Street, stating that Main Street was unable to meet its verification standards, and msUSD fell more than 70% that day (The Block). Main Street said its assets remained fully backed (as stated by Main Street, per crypto.news). Accountable also provided proof-of-solvency services for Altura, and on Jun 21 Altura's CEO announced an orderly wind-down of the Altura vault after what he called an unprecedented level of withdrawal requests.",
    impact:
      "Altura's CEO reported more than 8.5M USDT of instant redemptions in the 24 hours before the announcement. Altura states it never had any exposure to Main Street or its underlying strategies, and that the price per share had not been reduced and no funds had been lost (as stated by Altura, Jun 22, 2026). No loss figure is given in the sources.",
    status:
      'Withdrawals paused as of Jun 22, 2026, while Altura unwinds all positions; it stated market-making strategies would be inactive within 72 hours and RWA positions would take longer (as stated by Altura). Later status is not verified.',
    sources: [
      {
        label: 'The Block: Altura winds down stablecoin vault',
        url: 'https://www.theblock.co/amp/post/405477/altura-winds-down-stablecoin-vault',
      },
      {
        label: 'crypto.news: Main Street defends msUSD backing',
        url: 'https://crypto.news/mainstreet-defends-msusd-backing-after-85-price-drop/',
      },
      {
        label: 'Accountable on X: service agreement with Main Street terminated (Jun 20, 2026)',
        url: 'https://x.com/AccountableData/status/2068317918031761747',
      },
      {
        label: 'Altura on X: no exposure to Main Street (Jun 21, 2026)',
        url: 'https://x.com/AlturaDeFi/status/2068600421057208825',
      },
      {
        label: "Altura's CEO on X: orderly wind-down (Jun 21, 2026)",
        url: 'https://x.com/ranveerar89/status/2068771004500025391',
      },
      {
        label: 'Altura on X: withdrawals paused (Jun 22, 2026)',
        url: 'https://x.com/AlturaDeFi/status/2069125770719740387',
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
    date: '2026-02-24',
    title: 'Midas replaces MEV Capital as strategy manager for mMEV and mevBTC',
    summary:
      'Midas said it had concluded all business with MEV Capital and appointed RockawayX as strategy manager for mMEV and mevBTC, effective immediately. Midas stated that all pending redemptions had been processed at the latest verified price (per The Block).',
    impact:
      "Midas product-level loss is not stated. The Block reports MEV Capital's AUM fell about 80% in four months, to about $300 million, and cites a report by The Big Whale of direct losses above $10M after an Oct 10, 2025 depeg.",
    status:
      'On Apr 30, 2026, Midas said mMEV would be discontinued on May 10, 2026, after the launch of mROX with RockawayX as manager, and advised holders to withdraw and reinvest in mROX (as stated by Midas). The sources state no later change for mevBTC.',
    sources: [
      {
        label: 'Midas on X: MEV Capital replaced by RockawayX (Feb 24, 2026)',
        url: 'https://x.com/MidasRWA/status/2026425044579037190',
      },
      {
        label: 'The Block: MEV Capital AUM falls 80%',
        url: 'https://www.theblock.co/post/391443/mev-capital-aum-collapses-80-four-months-belem-absorbs-team',
      },
      {
        label: 'Midas: April 2026 recap',
        url: 'https://blog.midas.app/midas-in-april-2026-recap/',
      },
    ],
    verifiedAt: VERIFIED,
    productSlugs: ['midas-mmev', 'midas-mevbtc'],
    curators: [{ name: 'MEV Capital', match: ['MEV Capital'] }],
    morphoVaults: [],
    providers: ['midas'],
  },
  {
    id: 'usual-usd0pp-floor-change',
    date: '2025-01-09',
    title: 'Usual cuts the USD0++ redemption floor, hitting Morpho markets that priced it at $1',
    summary:
      "Usual changed USD0++ redemption from $0.995 to a $0.87 floor without prior notice, and USD0++ fell as low as $0.90 on Curve (as stated by MEV Capital). The Usual Boosted USDC vault on Morpho, curated by MEV Capital, lent into markets that priced USD0++ at a hardcoded 1 USDC (as stated by Usual's founder).",
    impact:
      'MEV Capital states the vault took no bad debt: it flagged liquidatable positions to Usual, the only party able to redeem USD0++ at par, moved borrowers to new markets priced at the $0.87 floor and set its curator fee to 0% on Jan 10, 2025 (as stated by MEV Capital).',
    status:
      "Hardcoded markets retired and the 10% curator fee restored, as stated in MEV Capital's post-mortem of Feb 12, 2025.",
    sources: [
      {
        label: 'Morpho forum: MEV Capital post-mortem on the Usual USDC vault (Feb 12, 2025)',
        url: 'https://forum.morpho.org/t/usual-boosted-usdc-vault-whitelisting/686/16',
      },
      {
        label: "Morpho forum: Usual's founder on the hardcoded markets (Jan 11, 2025)",
        url: 'https://forum.morpho.org/t/usual-boosted-usdc-vault-whitelisting/686/11',
      },
      {
        label: 'MEV Capital on X: statement on the Usual USDC vault (Jan 10, 2025)',
        url: 'https://x.com/MEVCapital/status/1877699650783687078',
      },
      { label: 'Rekt: Unusual Money', url: 'https://rekt.news/unusual-money' },
    ],
    verifiedAt: VERIFIED,
    productSlugs: [],
    curators: [{ name: 'MEV Capital', match: ['MEV Capital'] }],
    morphoVaults: [
      {
        name: 'Usual Boosted USDC',
        chainId: 1,
        slug: 'morpho-1-0xd63070114470f685b75b74d60eec7c1113d33a3d',
      },
    ],
    providers: ['morpho'],
  },
  {
    id: 'mf-one-nav-markdown',
    date: '2025-12-03',
    title: 'mF-ONE NAV marked down about 2% after a First Brands-linked default',
    summary:
      "Fasanara's fund administrator applied more conservative assumptions to a large default in the fund's loan book linked to the First Brands bankruptcy, and the lower NAV was pushed on-chain through the mF-ONE price feed (Steakhouse Financial, Chaos Labs). The feed moved from 1.06110244 to 1.03917814 at 19:52 UTC on Dec 3, 2025, a fall of 2.07%.",
    impact:
      'mF-ONE holders took the 2.07% markdown. Steakhouse Financial, whose Smokehouse USDC vault was the only vault exposed to the mF-ONE/USDC market on Morpho, states the update did not make any position liquidatable, and Chaos Labs states Morpho lenders were not affected and no bad debt was generated.',
    status:
      'As of Feb 23, 2026, Chaos Labs found no additional impairment at Fasanara beyond the 2% markdown in public disclosures.',
    sources: [
      {
        label: 'Steakhouse Financial on X: Primer and FAQs for mF-ONE (Dec 4, 2025)',
        url: 'https://x.com/SteakhouseFi/status/1996698413795094644',
      },
      {
        label: 'Chaos Labs: mF-ONE, private credit and public liquidity',
        url: 'https://chaoslabs.xyz/posts/mf-one-private-credit-public-liquidity',
      },
      {
        label: 'Etherscan: mF-ONE/USD feed update, round 104 (Dec 3, 2025)',
        url: 'https://etherscan.io/tx/0x1427502041bc4138cb7ef7b6aac0aad00ec5bd9e868db7a61e237dcd53dd5094',
      },
    ],
    verifiedAt: VERIFIED,
    productSlugs: ['midas-mfone'],
    curators: [
      { name: 'Fasanara', match: ['Fasanara'] },
      { name: 'Steakhouse Financial', match: ['Steakhouse Financial', 'Steakhouse'] },
    ],
    morphoVaults: [
      {
        name: 'Smokehouse USDC',
        chainId: 1,
        slug: 'morpho-1-0xbeefff209270748ddd194831b3fa287a5386f5bc',
      },
    ],
    providers: ['midas', 'morpho'],
  },
  {
    id: 'kelp-rseth-bridge-exploit',
    date: '2026-04-18',
    title: 'Kelp rsETH bridge exploit leads Midas, Upshift, Tydro and Kamino to pause',
    summary:
      "An attacker used LayerZero's EndpointV2 to make Kelp's rsETH bridge release 116,500 rsETH, worth about $292 million, at 17:35 UTC (The Block). Midas paused all mToken minting and redemptions as a precaution (as stated by Midas). Upshift paused its High Growth ETH and Kelp Gain vaults (Galaxy Research). The Aave Guardian froze wrsETH on Ink, Tydro's Aave instance (Aave governance). Kamino, which listed no rsETH, set its LayerZero-bridged reserves (USDS, LBTC and FBTC) to reduce-only (Kamino governance forum).",
    impact:
      "No loss is stated for Midas or Kamino products. Yearn's curation report (Sep 9, 2026) reads a fall in the hgETH exchange rate after the pause and says its cause is not publicly documented. No figure is stated for Kelp Gain.",
    status:
      'Midas resumed minting and standard redemptions for most mTokens on Apr 21, 2026 (as stated by Midas). Yearn reports hgETH was unpaused between late April and late June 2026. The sources do not state when Kelp Gain reopened or when Kamino lifted reduce-only.',
    sources: [
      {
        label: "The Block: Kelp DAO's rsETH bridge exploited for about $292 million",
        url: 'https://www.theblock.co/post/397988/kelp-daos-rseth-bridge-apparently-exploited-for-roughly-292-million-in-layerzero-based-attack',
      },
      {
        label: 'Midas: April 2026 recap',
        url: 'https://blog.midas.app/midas-in-april-2026-recap/',
      },
      {
        label: 'Galaxy Research: KelpDAO/LayerZero exploit',
        url: 'https://www.galaxy.com/insights/research/kelpdao-layerzero-exploit-defi',
      },
      {
        label: 'Aave governance: rsETH incident, freezes (Apr 18, 2026)',
        url: 'https://governance.aave.com/t/rseth-incident-2026-04-18/24481',
      },
      {
        label: 'Aave governance: rsETH incident report (Apr 20, 2026)',
        url: 'https://governance.aave.com/t/rseth-incident-report-april-20-2026/24580',
      },
      {
        label: 'Kamino governance forum: Allez Labs April 2026 report',
        url: 'https://gov.kamino.finance/t/878',
      },
      {
        label: 'Yearn curation: hgETH report (Sep 9, 2026)',
        url: 'https://curation.yearn.fi/report/kerneldao-hgeth/',
      },
    ],
    verifiedAt: VERIFIED,
    productSlugs: [
      'upshift-1-0xc824a08db624942c5e5f330d56530cd1598859fd',
      'upshift-1-0xe1b4d34e8754600962cd944b535180bd758e6c2e',
    ],
    productReasons: {
      'upshift-1-0xc824a08db624942c5e5f330d56530cd1598859fd':
        'Listed here because Upshift paused its High Growth ETH and Kelp Gain vaults after the exploit (Galaxy Research).',
      'upshift-1-0xe1b4d34e8754600962cd944b535180bd758e6c2e':
        'Listed here because Upshift paused its High Growth ETH and Kelp Gain vaults after the exploit (Galaxy Research).',
    },
    curators: [],
    morphoVaults: [],
    providers: ['midas', 'upshift', 'tydro', 'kamino'],
  },
  {
    id: 'tydro-oracle-provider-pause',
    date: '2026-05-04',
    title: 'Tydro pauses all markets after its oracle provider reports an attack',
    summary:
      "On May 4, 2026, Chaos Labs, Tydro's price feed provider, reported an attack and recommended an immediate pause of all markets, and Tydro paused them (ChainCatcher, Cointelegraph). Tydro kept the markets paused until it had moved to Chainlink price feeds; RedStone deployed emergency feeds on Ink within 48 hours.",
    impact:
      'Tydro stated there were no abnormal price feeds before or after the pause and that user positions were unaffected (as stated by Tydro, per ChainCatcher). No loss is stated.',
    status:
      'Tydro planned to restore withdrawals, deposits and repayments from May 10, 2026, after its Chainlink oracle upgrade (as announced by Tydro, per KuCoin News). The reopening itself is not verified here.',
    sources: [
      {
        label: 'ChainCatcher: Tydro stays paused until its Chainlink migration',
        url: 'https://www.chaincatcher.com/en/article/2263288',
      },
      {
        label: 'Cointelegraph: Kelp DAO fallout pushes DeFi protocols toward Chainlink',
        url: 'https://cointelegraph.com/news/kelp-dao-exploit-prompts-defi-protocols-rethink-oracle-providers',
      },
      {
        label: 'RedStone: from emergency deployment on Ink to a data layer for Tydro',
        url: 'https://www.redstone.finance/blog/redstone-powering-tydro-from-emergency-deployment-on-ink-to-an-official-data-layer/',
      },
      {
        label: 'KuCoin News: Tydro to resume all functions on May 10',
        url: 'https://www.kucoin.com/news/flash/tydro-to-resume-all-functions-on-may-10-after-chainlink-oracle-upgrade',
      },
    ],
    verifiedAt: VERIFIED,
    productSlugs: [],
    curators: [],
    morphoVaults: [],
    providers: ['tydro'],
  },
  {
    id: 'atoma-index-skhynix-unrealised-loss',
    date: '2026-08-13',
    title: 'Atoma Index took a temporary unrealised loss on its SK Hynix arbitrage',
    summary:
      'Atoma reports a temporary unrealised loss on the Atoma Index SKHYNIX/SKHY arbitrage from Aug 13 to Oct 6, 2026: the spread widened twice, in August and in September (as stated by Atoma).',
    impact:
      "Atoma's factsheet does not size the loss in its event log. The loss was unrealised, and Atoma states it was recovered when the spread converged.",
    status: 'Recovered by Oct 6, 2026, as stated by Atoma in its November 2026 factsheet.',
    sources: [
      {
        label: 'Atoma: monthly factsheets (November 2026 issue)',
        url: 'https://docs.atoma.fi/resources/factsheets',
      },
    ],
    verifiedAt: VERIFIED,
    productSlugs: ['atoma-index'],
    curators: [{ name: 'Atoma', match: ['Atoma'] }],
    morphoVaults: [],
    providers: ['atoma'],
  },
  {
    id: 'oct-2026-security-incident-pauses',
    date: '2026-10-29',
    title: 'Midas, Tydro and Kamino pause some functions during an Oct 29 security incident',
    summary:
      'On Oct 29, 2026, Midas paused instant redemptions and some new investments after what it called a potential security incident in the wider market; standard redemptions and pricing kept running (as stated by Midas). Tydro froze its lending markets, citing recent reported exploits, and kept a lower USDC borrow cap until Binance confirmed full isolation of the impact (The Defiant). Kamino said it was unaffected by the Binance situation and paused borrowing in its SOL/BTC Market (as stated by Kamino).',
    impact:
      'No loss is stated. Midas states its assets were unaffected and that mTokens saw net inflows over the period. Tydro kept repayments, withdrawals and liquidations available during its freeze (The Defiant).',
    status:
      "Midas restored instant redemptions step by step after verifying the underlying assets, price oracles and contracts (as stated by Midas). Tydro's market parameters were back to their pre-freeze state on Oct 31, 2026 (as stated by Tydro, per The Defiant).",
    sources: [
      {
        label: 'Midas: October 2026 recap',
        url: 'https://blog.midas.app/midas-in-october-2026-recap/',
      },
      {
        label: 'Midas on X: incident response (Oct 30, 2026)',
        url: 'https://x.com/MidasRWA/status/2116264607845351777',
      },
      {
        label: 'The Defiant, republished by cryptonews.net: Tydro restores its USDC borrow cap',
        url: 'https://cryptonews.net/news/defi/33682739/',
      },
      {
        label: 'Kamino on X: SOL/BTC Market borrowing paused (Oct 29, 2026)',
        url: 'https://x.com/kamino/status/2115927540212650346',
      },
    ],
    verifiedAt: VERIFIED,
    productSlugs: [],
    curators: [],
    morphoVaults: [],
    providers: ['midas', 'tydro', 'kamino'],
  },
  {
    id: 'k3-capital-sbold-exploit',
    date: '2026-11-18',
    title: "Attackers drain K3 Capital's sBOLD vault",
    summary:
      "Attackers flash-loaned wstETH, self-liquidated a Liquity V2 trove into the stability pools, minted cheap sBOLD shares and redeemed other depositors' BOLD (as stated by Blockaid). K3 Capital, which built sBOLD, said it was investigating malicious activity and had paused the contracts.",
    impact:
      'Blockaid reported about $3.43M drained across about 34 transactions while the exploit was ongoing; K3 Capital gave no loss figure (Unchained). sBOLD is not a tracked product, and the sources name no tracked K3 Capital vault.',
    status:
      'Contracts paused and under investigation as of Nov 18, 2026 (as stated by K3 Capital). No cause, loss figure or compensation plan from K3 Capital is verified.',
    sources: [
      {
        label: 'Unchained: K3 Capital pauses sBOLD contracts',
        url: 'https://unchainedcrypto.com/k3-capital-pauses-sbold-contracts-blockaid-says-attackers-have-drained-3-43m/',
      },
      {
        label: 'Blockaid on X: sBOLD exploit alert (Nov 18, 2026)',
        url: 'https://x.com/blockaid_/status/2123036162847613184',
      },
      {
        label: 'K3 Capital on X: contracts paused (Nov 18, 2026)',
        url: 'https://x.com/k3_capital/status/2123040539578970305',
      },
      {
        label: 'Liquity: sBOLD, built by K3 Capital',
        url: 'https://www.liquity.org/blog/sbold---the-on-chain-defi-savings-account',
      },
    ],
    verifiedAt: VERIFIED,
    productSlugs: [],
    curators: [{ name: 'K3 Capital', match: ['K3 Capital'] }],
    morphoVaults: [],
    providers: [],
  },
  {
    id: 'kamino-kicusdc-withdrawal-queue',
    date: '2026-12-09',
    dateNote: "Date of Kamino's statement on the queue; the queue had built up before then.",
    title: 'Kamino Institutional Commodity Yield had a $13.3M withdrawal queue on Dec 9, 2026',
    summary:
      "Withdrawals above the vault's instant liquidity buffer enter a first-in, first-out queue that clears as deposits, interest and loan repayments arrive. Kamino's co-founder said instant liquidity tightened during the broader crypto selloff, leaving a $13.3M open queue with a 7.3-day median age; the oldest open request, 17.7 days old, was 98.2% filled (as stated by Kamino).",
    impact:
      "Kamino states there is zero impairment, that both active commodity loans are healthy and overcollateralised with none in margin call, and that queued positions keep earning yield until they settle (as stated by Kamino). Kamino's risk documentation states that capital in active loans cannot be retrieved before loan maturity and that there is no early redemption mechanism.",
    status:
      'Queue open as of Dec 9, 2026. Kamino expected an interest payment of about $1M the following week to go to the front of the queue (as stated by Kamino). Later status is not verified.',
    sources: [
      {
        label: 'Kamino co-founder on X: kicUSDC queue (Dec 9, 2026)',
        url: 'https://x.com/y2kappa/status/2130471409008693545',
      },
      {
        label: 'Kamino docs: Institutional Yield risks',
        url: 'https://docs.kamino.com/products/institutional-yield/risks',
      },
    ],
    verifiedAt: VERIFIED,
    productSlugs: ['kamino-b5pjfzaikjyueuqb2694nhrsjcam67uujawqjztvtzr6'],
    curators: [],
    morphoVaults: [],
    providers: ['kamino'],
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
