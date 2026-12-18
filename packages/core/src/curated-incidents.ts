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
const VERIFIED_DEC_15 = '2026-12-15';
const VERIFIED_DEC_16 = '2026-12-16';
const VERIFIED_DEC_18 = '2026-12-18';

export const CURATED_INCIDENTS: readonly CuratedIncident[] = z.array(CuratedIncident).parse([
  {
    id: 'stream-finance-xusd',
    date: '2025-11-04',
    title: 'Stream Finance halts deposits and withdrawals after a $93M loss',
    summary:
      "Stream Finance suspended deposits and withdrawals after an external fund manager overseeing Stream funds disclosed a loss of about $93 million (as stated by Stream). Stream's xUSD, xBTC and xETH were rehypothecated across lending protocols including Euler, Silo, Morpho and Sonic. By Nov 6, 2025, xUSD was trading below $0.20 (The Block).",
    impact:
      'Analysts at YieldsAndMore estimated about $285M of Stream-related debt, excluding indirect exposure, with TelosC ($123.6M), Elixir ($68M) and MEV Capital ($25.4M) the largest linked curators; this is an estimate, as reported by The Block. MEV Capital stated its Arbitrum USDC vault on Morpho realised a loss of about 600K USDC of the remaining 5M USDC when it removed the Stream xUSD/USDC market (as stated by MEV Capital). Hyperithm stated Stream held about $75M of leveraged mHYPER positions, that mHYPER holders remained unaffected, and that Stream had fully unwound the position by Nov 5, 2025 (as stated by Hyperithm). Gauntlet states its vaults had no positions in Stream/xUSD or other impacted assets and suffered no losses (as stated by Gauntlet). Euler Labs states Stream had borrowed much of the supply on Euler’s Plasma deployment, which was effectively wiped out by the default, with no figure given (as stated by Euler Labs). Total depositor losses are not stated.',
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
      {
        label: 'Euler Labs: Q1 2026 report (Apr 7, 2026)',
        url: 'https://www.euler.finance/blog/euler-q1-2026',
      },
    ],
    verifiedAt: VERIFIED_DEC_15,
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
    providers: ['morpho', 'midas', 'euler'],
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
      'About $6.2M of USDC from Morpho vaults flowed into the affected markets after the exploit, about 96% of it from Gauntlet vaults (Rekt); Oak Research counts it as bad debt. 9Summits reported about $41,000 of residual bad debt. KPK states its Ethereum funds recovered with zero depositor loss (as stated by KPK, per DL News). Sentora states it had no exposure (as stated by Sentora). Midas confirmed mAPOLLO redeemed its USR position in full (per Rekt). Fluid incurred about $21M of bad debt and states there was no impact to user deposits (as stated by Fluid).',
    status:
      'Resolv paused all protocol functions and revoked the compromised role (The Block, Rekt). Its recovery plan paid 1 USDC per pre-exploit USR and states that recovery for USDC and USDT supplied to lending markets runs through the protocol or curator; the recovery portal closed on Sep 27, 2026 (as stated by Resolv). Gauntlet and Resolv agreed compensation on Jun 4, 2026, opening more than 4.37M USDC of claims for affected Gauntlet vault users, and Re7 Labs opened a 223,000 USDC pool for users of its Re7 USDC Base and Re7 USDC Core Mainnet vaults (The Defiant). Fluid said on May 11, 2026 that Resolv, its treasury and its team would cover the remaining $19.3M; Yearn reports the last of that debt was cleared on Jul 21, 2026.',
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
      {
        label: 'Fluid forum: post-mortem and treasury actions (May 11, 2026)',
        url: 'https://gov.fluid.io/t/post-mortem-treasury-actions-and-forward-strategy-following-resolv-incident/1774',
      },
      { label: 'Yearn curation: Fluid report', url: 'https://curation.yearn.fi/report/fluid/' },
    ],
    verifiedAt: VERIFIED_DEC_15,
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
    providers: ['morpho', 'midas', 'fluid'],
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
    title: 'Kelp rsETH bridge exploit leads Midas, Upshift, Tydro, Kamino and others to pause',
    summary:
      "An attacker used LayerZero's EndpointV2 to make Kelp's rsETH bridge release 116,500 rsETH, worth about $292 million, at 17:35 UTC (The Block). Midas paused all mToken minting and redemptions as a precaution (as stated by Midas). Upshift paused its High Growth ETH and Kelp Gain vaults (Galaxy Research). The Aave Guardian froze wrsETH on Ink, Tydro's Aave instance (Aave governance). Kamino, which listed no rsETH, set its LayerZero-bridged reserves (USDS, LBTC and FBTC) to reduce-only (Kamino governance forum). Fluid froze its rsETH markets within hours (Yearn). Ethena and Sky paused their LayerZero bridges for USDe and USDS. Aave froze rsETH, which the attacker had used as collateral to borrow WETH, and Compound paused withdrawals in several markets (Aave and Compound governance).",
    impact:
      "No loss is stated for Midas or Kamino products. Yearn's curation report (Sep 9, 2026) reads a fall in the hgETH exchange rate after the pause and says its cause is not publicly documented. No figure is stated for Kelp Gain. Fluid temporarily prevented withdrawals from its ETH Lite vault and states all losses were covered (as stated by Fluid).",
    status:
      'Midas resumed minting and standard redemptions for most mTokens on Apr 21, 2026 (as stated by Midas). Yearn reports hgETH was unpaused between late April and late June 2026. The sources do not state when Kelp Gain reopened or when Kamino lifted reduce-only. Ethena restored its bridges by Apr 22 (KuCoin News). Sky reopened the Solana route in May while Avalanche stayed paused (Sky governance). Aave Labs states the backing of rsETH was restored by May 26 and all Aave markets returned to normal operation.',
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
      {
        label: 'Live Bitcoin News: Ethena extends its bridge halt (Apr 20, 2026)',
        url: 'https://www.livebitcoinnews.com/ethena-extends-oft-bridge-halt-pending-rseth-root-cause-analysis/',
      },
      {
        label: 'KuCoin News: Ethena restores its bridges (Apr 22, 2026)',
        url: 'https://www.kucoin.com/news/flash/ethena-restores-layerzero-cross-chain-bridge-for-susde-and-usde-enhances-security',
      },
      {
        label: 'KuCoin News: Sky pauses the USDS bridge (Apr 19, 2026)',
        url: 'https://www.kucoin.com/news/flash/sky-pauses-usds-oft-cross-chain-bridge-amid-rseth-security-incident',
      },
      {
        label: 'Sky governance: unpause the Solana bridge (May 7, 2026)',
        url: 'https://vote.sky.money/executive/template-executive-vote-unpause-solana-skylink-bridge-increase-gsm-pause-delay-april-2026-monthly-settlement-cycle-update-staking-rewards-prime-agent-proxy-spells-may-7-2026',
      },
      { label: 'Yearn curation: Fluid report', url: 'https://curation.yearn.fi/report/fluid/' },
      {
        label: 'Fluid forum: post-mortem and treasury actions (May 11, 2026)',
        url: 'https://gov.fluid.io/t/post-mortem-treasury-actions-and-forward-strategy-following-resolv-incident/1774',
      },
      {
        label: 'Aave Labs: report with the rsETH resolution',
        url: 'https://governance.aave.com/t/26342',
      },
      { label: 'Compound forum: rsETH pause', url: 'https://www.comp.xyz/t/7732' },
    ],
    verifiedAt: VERIFIED_DEC_15,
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
    providers: ['midas', 'upshift', 'tydro', 'kamino', 'fluid', 'ethena', 'sky'],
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
      'On Oct 29, 2026, Midas paused instant redemptions and some new investments after what it called a potential security incident in the wider market; standard redemptions and pricing kept running (as stated by Midas). Tydro froze its lending markets, citing recent reported exploits, and kept a lower USDC borrow cap until Binance confirmed full isolation of the impact (The Defiant). Kamino said it was unaffected by the Binance situation and paused borrowing in its SOL/BTC Market (as stated by Kamino). Aave froze 175 reserves on Aave V3 across 16 networks and 117 on Aave V4, after the Binance exploiter supplied 60M USDT and borrowed 19,762 WETH (LlamaRisk). Compound paused supply on its major markets (Compound forum).',
    impact:
      'No loss is stated. Midas states its assets were unaffected and that mTokens saw net inflows over the period. Tydro kept repayments, withdrawals and liquidations available during its freeze (The Defiant). On Compound, repayments stayed available on L2 markets but were paused on Ethereum (Compound forum).',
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
      {
        label: "Aave governance: Binance exploit, Aave's response by LlamaRisk",
        url: 'https://governance.aave.com/t/binance-hot-wallet-exploit-aaves-response/25954',
      },
      { label: 'Compound forum: market pause', url: 'https://www.comp.xyz/t/8203' },
    ],
    verifiedAt: VERIFIED_DEC_15,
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
  {
    id: 'sky-stusds-withdrawal-liquidity',
    date: '2026-11-10',
    dateNote: 'First day the pool was fully lent, per Bitquery.',
    title: 'Sky stUSDS pool is fully lent, leaving depositors unable to withdraw on demand',
    summary:
      "stUSDS lends USDS against staked SKY. Bitquery found the pool fully lent from Nov 10, 2026, with liquidations switched off and one borrower owing 48% of it. On Nov 20 at 17:50 UTC, $60,484 of about $161.6 million was available for immediate withdrawal (CryptoSlate, citing Spark's data). Sky co-founder Rune Christensen said on Nov 23 that he had repaid 3 million USDS and still owed about 77 million (Protos).",
    impact:
      'Holders could redeem only as borrowers repaid or others deposited. stUSDS traded near $0.88 on Curve on Nov 23 (Protos). No realised loss is stated. Sky Frontier Foundation states USDS and sUSDS are separate from stUSDS and were not affected.',
    status:
      "A group led by Galaxy Digital agreed to buy about 3.227 billion SKY for about $103 million (as stated by Sky Frontier Foundation, Nov 30, 2026). About $69.4 million repaid Christensen's stUSDS borrowing, and new borrowing was disabled (Bankless). On Dec 7, $49.9 million was available for withdrawal, with about $90 million still lent out (Cryptopolitan). Later status is not verified.",
    sources: [
      {
        label: 'Sky Frontier Foundation: SKY sale to Galaxy-led group (Nov 30, 2026)',
        url: 'https://insights.skyeco.com/insights/sky-frontier-foundation-announces-sky-token-sale-to-galaxy-digital',
      },
      {
        label: 'Bitquery: stUSDS pool investigation (Nov 19, 2026)',
        url: 'https://bitquery.io/investigations/sky-stusds-rune-eth-loan',
      },
      {
        label: 'CryptoSlate: stUSDS withdrawal liquidity',
        url: 'https://cryptoslate.com/sky-offers-nearly-30-yield-but-99-96-of-its-lending-vault-is-unavailable-for-immediate-withdrawals/',
      },
      {
        label: 'Protos: stUSDS pool drained after repayment (Nov 23, 2026)',
        url: 'https://protos.com/usds-stakers-drain-sky-liquidity-pool-in-24-seconds/',
      },
      {
        label: 'Bankless: stUSDS crunch eases after repayment',
        url: 'https://www.bankless.com/read/news/skys-stusds-crunch-eases-after-69m-repayment',
      },
      {
        label: 'Cryptopolitan, republished by cryptonews.net (Dec 7, 2026)',
        url: 'https://cryptonews.net/news/defi/33864941/',
      },
    ],
    verifiedAt: VERIFIED_DEC_15,
    productSlugs: [],
    curators: [],
    morphoVaults: [],
    providers: ['sky'],
  },
  {
    id: 'sky-usds-psm-outflow',
    date: '2026-11-19',
    title: 'More than $2 billion of USDS is swapped for USDC in one day',
    summary:
      "Holders swapped more than $2 billion of USDS for USDC through Sky's Peg Stability Module on Nov 19, 2026. The same day, CoinDesk reported Inca Digital research linking $518 million of the module's transactions over five years to illicit activity; Block Analitica, a risk adviser to Sky, disputed parts of it (Cointelegraph).",
    impact:
      "The module's USDC reserve fell from 2.56 billion to 867 million before a repayment refilled part of it (CryptoSlate). Sky states USDS held its $1 peg, swaps stayed one-for-one and the balance never fell below $800 million (per crypto.news). USDS supply fell nearly 40% in one day, to about 3.2 billion (Cointelegraph). No loss is stated.",
    status:
      "The reserve was 1.76 billion USDC at 12:38 UTC on Nov 23, 2026, or 28.3% of circulating USDS and DAI, below Sky's 30% target (CryptoSlate). Later status is not verified.",
    sources: [
      {
        label: 'Cointelegraph: Sky sees $2 billion in withdrawals',
        url: 'https://cointelegraph.com/news/sky-protocol-sees-2b-in-stablecoin-withdrawals-disputes-illicit-fund-claims',
      },
      {
        label: 'CryptoSlate: Sky USDC reserve, Nov 19 to 23',
        url: 'https://cryptoslate.com/more-than-2-billion-rushed-out-of-skys-stablecoin-in-a-single-day/',
      },
      {
        label: 'crypto.news: Sky statement on the swaps',
        url: 'https://crypto.news/sky-usds-psm-outflows/',
      },
    ],
    verifiedAt: VERIFIED_DEC_15,
    productSlugs: ['sky-susds'],
    productReasons: {
      'sky-susds':
        'Listed here because sUSDS is redeemed for USDS, the token swapped in the outflow. Sky states swaps stayed one-for-one; no loss to sUSDS is stated.',
    },
    curators: [],
    morphoVaults: [],
    providers: ['sky'],
  },
  {
    id: 'makerdao-dai-usdc-depeg',
    date: '2023-03-11',
    title: 'DAI falls below $1 with USDC after the Silicon Valley Bank collapse',
    summary:
      "DAI, issued by MakerDAO (now Sky) and then 54.5% backed by USDC, fell with it after Circle confirmed that about $3.3 billion of USDC reserves were held at Silicon Valley Bank (The Block). MakerDAO's module kept accepting USDC one-for-one for DAI up to a 950 million daily cap (Federal Reserve staff).",
    impact:
      'DAI fell to as low as $0.88 on Mar 11, 2023 (NewsBTC). Federal Reserve staff state that DAI remained solvent and overcollateralised. No holder loss figure is stated.',
    status:
      'DAI was back at $0.99 on Mar 13, 2023. An emergency proposal to cut the daily mint limit to 250 million DAI had majority support (NewsBTC).',
    sources: [
      {
        label: 'Federal Reserve: FEDS Notes on SVB and stablecoins (Dec 17, 2025)',
        url: 'https://www.federalreserve.gov/econres/notes/feds-notes/in-the-shadow-of-bank-run-lessons-from-the-silicon-valley-bank-failure-and-its-impact-on-stablecoins-20251217.html',
      },
      {
        label: 'The Block: MakerDAO emergency proposal (Mar 11, 2023)',
        url: 'https://www.theblock.co/news/defi/2023-03-11-makerdao-launches-emergency-proposal-to-limit-usdc-exposure-219039',
      },
      {
        label: 'NewsBTC: DAI price and emergency vote',
        url: 'https://www.newsbtc.com/news/how-makerdao-intervened-saving-dai-from-depegging/',
      },
    ],
    verifiedAt: VERIFIED_DEC_15,
    productSlugs: [],
    curators: [],
    morphoVaults: [],
    providers: ['sky'],
  },
  {
    id: 'ethena-gmbh-bafin-wind-up',
    date: '2025-03-21',
    title: 'BaFin bars Ethena GmbH from offering USDe, then orders its wind-up',
    summary:
      'On Mar 21, 2025, BaFin prohibited Ethena GmbH from offering USDe to the public and instructed it to have its reserve assets frozen by the custodians. Ethena GmbH withdrew its MiCAR application on Apr 3, and on Apr 14 BaFin ordered it to wind up the business that required authorisation.',
    impact:
      'BaFin imposed a coercive fine of EUR 600,000 on Apr 4, 2025, and stated that secondary-market trading in USDe was no longer permissible in the European Union. Holders had from Jun 25 to Aug 6, 2025 to assert redemption claims against Ethena GmbH. No holder loss is stated.',
    status:
      'BaFin stated that claims from Aug 7, 2025 may only be asserted against Ethena (BVI) Limited. Completion of the redemption process and the amount redeemed are not verified.',
    sources: [
      {
        label: 'BaFin: new business with USDe prohibited (Mar 21, 2025)',
        url: 'https://www.bafin.de/SharedDocs/Veroeffentlichungen/EN/Verbrauchermitteilung/weitere/2025/meldung_2025_03_21_Ethena_GmbH_en.html',
      },
      {
        label: 'BaFin: winding-up ordered (Apr 15, 2025)',
        url: 'https://www.bafin.de/SharedDocs/Veroeffentlichungen/EN/Verbrauchermitteilung/weitere/2025/meldung_2025_04_15_Ethena_GmbH_en.html',
      },
      {
        label: 'BaFin: redemption process (Jun 25, 2025)',
        url: 'https://www.bafin.de/SharedDocs/Veroeffentlichungen/EN/Verbrauchermitteilung/weitere/2025/meldung_2025_06_25_Ethena_GmbH_en.html',
      },
    ],
    verifiedAt: VERIFIED_DEC_15,
    productSlugs: ['ethena-susde'],
    productReasons: {
      'ethena-susde':
        "Listed here because sUSDe is staked USDe, the token BaFin's measures concern. No loss to sUSDe holders is stated.",
    },
    curators: [],
    morphoVaults: [],
    providers: ['ethena'],
  },
  {
    id: 'usde-binance-price-drop',
    date: '2025-10-10',
    title: 'USDe falls below $0.66 on Binance during a market sell-off',
    summary:
      "USDe briefly fell below $0.66 on Binance, where BNSOL and WBETH also lost their pegs. Binance said the severe de-pegging occurred after 21:36 UTC (The Block). Ethena's founder attributed the USDe price to Binance's oracle using its own order book (Cointelegraph).",
    impact:
      "Binance said it paid about $283 million to users affected across the three assets; a USDe-only figure is not stated. Ethena's founder stated that minting and redemption kept working, that $2 billion of USDe was redeemed in 24 hours, and that price deviations on Curve, Fluid and Uniswap were 0.30% or less (per Cointelegraph).",
    status:
      'Binance said on Oct 12, 2025 that compensation had been paid in two batches (The Block).',
    sources: [
      {
        label: 'The Block: Binance pays $283 million (Oct 12, 2025)',
        url: 'https://www.theblock.co/news/markets/2025-10-12-binance-pays-283-million-in-compensation-following-fridays-depegs-covering-user-losses-374295',
      },
      {
        label: 'Cointelegraph: Ethena founder on the Binance oracle',
        url: 'https://cointelegraph.com/news/usde-depeg-oracle-issues-ethena-founder',
      },
    ],
    verifiedAt: VERIFIED_DEC_15,
    productSlugs: ['ethena-susde'],
    productReasons: {
      'ethena-susde':
        'Listed here because sUSDe is staked USDe. The fall was in the price of USDe on one exchange; no loss to sUSDe is stated.',
    },
    curators: [],
    morphoVaults: [],
    providers: ['ethena'],
  },
  {
    id: 'ethena-bybit-hack-discount',
    date: '2025-02-21',
    title: 'USDe and sUSDe trade at a discount after the Bybit hack',
    summary:
      'After funds were stolen from Bybit, an exchange Ethena used for hedging, USDe fell to $0.994 on Curve and 0.96 USDT on Bybit. sUSDe reached a discount of 8% to sDAI on Curve. The USDe discount on Curve lasted about an hour (Chaos Labs).',
    impact:
      'Six liquidations of sUSDe collateral on Aave totalled $22 million, with no bad debt for Aave (Chaos Labs). Ethena stated it had less than $30 million of unrealised profit and loss on Bybit, under half its reserve fund. No loss to USDe backing is stated.',
    status:
      'Ethena announced at 16:12 UTC the same day that its unrealised exposure to Bybit was zero. About $117 million of USDe had been redeemed when Chaos Labs wrote its post-mortem.',
    sources: [
      {
        label: 'Chaos Labs on Aave governance: Bybit event and USDe, update and post-mortem',
        url: 'https://governance.aave.com/t/chaos-labs-update-on-bybit-security-event-and-usde-market-reaction/21158',
      },
    ],
    verifiedAt: VERIFIED_DEC_15,
    productSlugs: ['ethena-susde'],
    curators: [],
    morphoVaults: [],
    providers: ['ethena'],
  },
  {
    id: 'maple-orthogonal-default',
    date: '2022-12-03',
    dateNote: 'Date Orthogonal said it was defaulting, per The Block.',
    title: 'Orthogonal Trading defaults on $36M of Maple loans',
    summary:
      'Orthogonal Trading defaulted on eight loans totalling $36 million, about 30% of active loans on Maple, after its funds became tied up on FTX. About $31 million was in the M11 USDC pool and $5 million in the M11 WETH pool, both run by M11 Credit (The Block). These pools came before syrupUSDC and syrupUSDT.',
    impact:
      'The Block reported a hit of roughly 80% for remaining investors in the M11 USDC pool and 17% in the M11 WETH pool. Other pools were not affected.',
    status:
      'Maple removed Orthogonal as a borrower and pool delegate, and expected to recover at least $2.5 million (The Block). Final recovery is not verified.',
    sources: [
      {
        label: 'The Block: Orthogonal Trading defaults on $36 million of loans',
        url: 'https://www.theblock.co/post/192097/maple-finance-default-orthogonal-trading',
      },
      {
        label: 'CoinDesk: Maple severs ties with Orthogonal Trading',
        url: 'https://www.coindesk.com/markets/2022/12/05/maple-finance-severs-ties-with-orthogonal-trading-alleging-it-misrepresented-financial-position',
      },
    ],
    verifiedAt: VERIFIED_DEC_15,
    productSlugs: [],
    curators: [],
    morphoVaults: [],
    providers: ['maple'],
  },
  {
    id: 'maple-babel-default',
    date: '2022-07-01',
    dateNote: 'The sources give the month (July 2022), not the day.',
    title: 'Babel Finance defaults on a $10M Maple loan',
    summary:
      'Babel Finance defaulted on a $10 million loan from the USDC pool run by Orthogonal on Maple (CoinDesk). On Jun 21, 2022, Maple had said there might be insufficient cash in its pools (CryptoSlate).',
    impact:
      "Creditors in the pool booked a $7.9 million loss. CoinDesk gives the haircut as 3.2% of the pool's $244 million of deposits in one article and 3.8% in another.",
    status: 'The loss was booked (CoinDesk). Later recovery is not verified.',
    sources: [
      {
        label: 'CoinDesk: Maple severs ties with Orthogonal Trading',
        url: 'https://www.coindesk.com/markets/2022/12/05/maple-finance-severs-ties-with-orthogonal-trading-alleging-it-misrepresented-financial-position',
      },
      {
        label: "CoinDesk via Yahoo: Maple Finance's $54M of sour debt",
        url: 'https://malaysia.news.yahoo.com/maple-finances-54m-sour-debt-035326041.html',
      },
      {
        label: 'CryptoSlate: Maple joins list of platforms facing liquidity issues',
        url: 'https://cryptoslate.com/crypto-lender-maple-finance-joins-list-of-platforms-facing-liquidity-issues/',
      },
    ],
    verifiedAt: VERIFIED_DEC_15,
    productSlugs: [],
    curators: [],
    morphoVaults: [],
    providers: ['maple'],
  },
  {
    id: 'maple-core-btc-yield-injunction',
    date: '2025-11-19',
    dateNote: 'Date Core Foundation announced the injunction; the order itself may be earlier.',
    title: "Cayman court blocks Maple's syrupBTC in a dispute with Core Foundation",
    summary:
      "The Grand Court of the Cayman Islands granted Core Foundation an injunction that blocked Maple from launching a competing bitcoin yield product and restricted its dealings in Core's token, pending arbitration (The Block). Maple denied any wrongdoing.",
    impact:
      'Core Foundation accused Maple of declaring impairments on millions of dollars of bitcoin deposited in the BTC Yield product (an allegation, per The Block). No final lender loss is stated. syrupUSDC and syrupUSDT are not named in the dispute.',
    status:
      'Settled on May 22, 2026: the terms are confidential (as stated by Maple). Whether BTC Yield lenders were repaid in full is not verified.',
    sources: [
      {
        label: 'The Block: Core Foundation secures injunction',
        url: 'https://www.theblock.co/post/379601/core-foundation-maple-finance-injunction',
      },
      {
        label: 'Maple: full and final settlement with Core Foundation (May 22, 2026)',
        url: 'https://maple.finance/insights/core-foundation-and-maple-international-operations-spc-reach-full-and-final-settlement',
      },
    ],
    verifiedAt: VERIFIED_DEC_15,
    productSlugs: [],
    curators: [],
    morphoVaults: [],
    providers: ['maple'],
  },
  {
    id: 'maple-web-app-compromise',
    date: '2026-02-09',
    dateNote: "Publication date of the report on Maple's announcement.",
    title: 'Maple takes its web app offline after a front-end attack',
    summary:
      "Maple announced a security vulnerability in its web application, said it had been fixed, and temporarily shut the app down (ChainCatcher). Protos described it as a front-end attack, in which malicious code on a project's site prompts users to transfer assets.",
    impact:
      'Maple stated that smart contracts and funds remained safe and unaffected (as stated by Maple, per Protos). The sources do not say whether any user lost funds through the site.',
    status: 'The web app was back online by Feb 16, 2026 (as stated by Maple, per Protos).',
    sources: [
      {
        label: 'ChainCatcher: Maple web application temporarily closed',
        url: 'https://www.chaincatcher.com/en/article/2244513',
      },
      {
        label: 'Protos: fresh wave of front-end attacks (Feb 16, 2026)',
        url: 'https://protos.com/defi-projects-hit-by-fresh-wave-of-front-end-attacks',
      },
    ],
    verifiedAt: VERIFIED_DEC_15,
    productSlugs: [],
    curators: [],
    morphoVaults: [],
    providers: ['maple'],
  },
  {
    id: 'fluid-usdc-lite-withdrawal-shortage',
    date: '2026-12-08',
    title: 'Fluid USDC Lite vault runs short of instant withdrawal liquidity',
    summary:
      "On Dec 8, 2026, Fluid's USDC Lite vault showed 0.47 USDC available for immediate withdrawal against about $29.5 million in total assets. Fluid's founder said heavy withdrawals during the market selloff had left it short of available funds and that some positions would need to be unwound (The Defiant). USDC Lite is a separate vault from the fUSDC lending token.",
    impact:
      'At 22:17 UTC on Dec 9, the Ethereum vault showed 0.010901 USDC available. Five withdrawals totalling 658.24 USDC were paid that day by the evening (CryptoSlate). No loss is stated.',
    status:
      'On Dec 10, Fluid said withdrawal liquidity had been topped up and is managed to meet demand (as stated by Fluid). At 16:12 UTC that day the vault showed 7,668,456 USDC available against $32.13 million in total assets (The Defiant).',
    sources: [
      {
        label: 'The Defiant, republished by cryptonews.net: USDC Lite replenishes withdrawal funds',
        url: 'https://cryptonews.net/news/defi/33883403/',
      },
      {
        label: 'CryptoSlate: one cent available for instant withdrawals',
        url: 'https://cryptoslate.com/fluids-29-6-million-usdc-vault-had-just-one-cent-available-for-instant-withdrawals/',
      },
    ],
    verifiedAt: VERIFIED_DEC_15,
    productSlugs: [],
    curators: [],
    morphoVaults: [],
    providers: ['fluid'],
  },
  {
    id: 'fluid-dex-swap-pause',
    date: '2026-11-26',
    title: 'Fluid pauses all DEX swaps after a security review',
    summary:
      'Fluid paused token swaps on its DEX on Nov 26, 2026, following a security review. Lending, borrowing, withdrawals, repayments and liquidations kept running (as stated by Fluid, per crypto.news).',
    impact:
      'Fluid stated that all funds were safe, with no reported losses (per Phemex News). While Smart Debt swaps were paused, borrowers paid interest without the offset from swap fees (Phemex News).',
    status:
      'Smart Collateral swaps were restored on Nov 29, 2026 (BitcoinWorld). Smart Debt swaps on six DEX v1 pools reopened at 23:14 UTC on Dec 7 (Phemex News).',
    sources: [
      {
        label: 'crypto.news: Fluid pauses DEX swaps',
        url: 'https://crypto.news/fluid-pauses-dex-swaps-following-mythos-5-2-security-review/',
      },
      {
        label: 'BitcoinWorld: Smart Collateral swaps restored',
        url: 'https://bitcoinworld.co.in/fluid-restores-smart-collateral-swaps/',
      },
      {
        label: 'Phemex News: Smart Debt swaps reopen',
        url: 'https://phemex.com/news/article/fluid-reopens-smart-debt-swaps-after-11day-security-pause-105934',
      },
    ],
    verifiedAt: VERIFIED_DEC_15,
    productSlugs: [],
    curators: [],
    morphoVaults: [],
    providers: ['fluid'],
  },
  {
    id: 'fluid-merkle-rewards-theft',
    date: '2026-06-01',
    dateNote: 'Date of the first reports; the theft happened shortly before.',
    title: "About $215,000 taken from Fluid's reward distributors",
    summary:
      'An attacker gained control of two operational keys used to create and approve reward lists, and directed distributions to one address (BitcoinWorld). The assets came from three reward distributors (ChainCatcher).',
    impact:
      "Reports put the loss at about $215,000, including 112,883 FLUID, 47,903 GHO and some cbBTC (ChainCatcher). A later report on Fluid's own account gives about 163,706 FLUID and 49,526 GHO (KuCoin News). Fluid said lending markets, vaults, the DEX and user deposits were not affected (as stated by Fluid, per BitcoinWorld).",
    status:
      'Fluid replaced the keys and moved the remaining reward funds within about 10 hours (ChainCatcher). It expected reward claims to resume within 10 days of Jun 2, 2026 (KuCoin News); the resumption is not verified.',
    sources: [
      {
        label: 'ChainCatcher: Fluid reward contract breached',
        url: 'https://www.chaincatcher.com/en/article/2268492',
      },
      {
        label: 'BitcoinWorld, republished by cryptonews.net',
        url: 'https://cryptonews.net/news/security/32946037/',
      },
      {
        label: 'KuCoin News: Fluid reports on the attack (Jun 2, 2026)',
        url: 'https://www.kucoin.com/news/flash/defi-protocol-fluid-reports-hack-impacting-backend-system-promises-full-loss-coverage',
      },
    ],
    verifiedAt: VERIFIED_DEC_15,
    productSlugs: [],
    curators: [],
    morphoVaults: [],
    providers: ['fluid'],
  },
  {
    id: 'centrifuge-1754-factory-overdue-loans',
    date: '2023-02-03',
    dateNote: "Date of CoinDesk's report; the loans were already overdue.",
    title: "All loans overdue in Centrifuge's 1754 Factory (Bling) pool",
    summary:
      'All 16 active loans in the pool, worth about $5.1 million, were past their repayment deadline. Across Centrifuge, about $5.8 million of loans in two pools were overdue (CoinDesk). The pool ran on an earlier version of Centrifuge, not the one that issues JTRSY and JAAA.',
    impact:
      'The loans were not repaid on time. A final investor loss figure is not stated in the sources.',
    status:
      'In October 2025, a Centrifuge representative said its own legal efforts had not achieved any recovery, and in December 2025 that the Centrifuge Network Foundation had exhausted the legal avenues available to it (Centrifuge forum).',
    sources: [
      {
        label: 'CoinDesk: Centrifuge accrues $6M unpaid debt',
        url: 'https://www.coindesk.com/markets/2023/02/03/decentralized-lending-protocol-centrifuge-accrues-6m-unpaid-debt',
      },
      {
        label: 'Centrifuge forum: 1754 Factory legal review thread',
        url: 'https://gov.centrifuge.io/t/1754-factory-proposed-legal-review-and-report-to-centrifuge-community/5322',
      },
    ],
    verifiedAt: VERIFIED_DEC_15,
    productSlugs: [],
    curators: [],
    morphoVaults: [],
    providers: ['centrifuge'],
  },
  {
    id: 'centrifuge-harbor-trade-default',
    date: '2023-07-20',
    dateNote: 'Date of the MakerDAO vote; the loans matured unpaid in April 2023.',
    title: 'MakerDAO halts lending to a Centrifuge pool after $2.1M of defaults',
    summary:
      'A borrower failed to repay $2.1 million of debt to the Harbor Trade Credit pool that matured in April 2023. The pool had minted about $1.5 million of DAI from MakerDAO (CoinDesk). MakerDAO voted to cut its 7 million debt ceiling to zero (Unchained).',
    impact:
      'A forum participant wrote in October 2023 that the three remaining assets in the pool had been in default since April 2023 (Centrifuge forum). A final loss is not stated.',
    status:
      'In March 2026, an investor wrote on the Centrifuge forum that they had received no update since 2023. The outcome is not verified.',
    sources: [
      {
        label: 'CoinDesk: MakerDAO votes to halt lending',
        url: 'https://www.coindesk.com/markets/2023/07/20/makerdao-votes-to-halt-lending-to-tokenized-credit-pool-after-2m-loan-default',
      },
      {
        label: 'Unchained: MakerDAO halts lending to tokenized credit pool',
        url: 'https://unchainedcrypto.com/makerdao-halts-lending-to-tokenized-credit-pool-after-2-million-default/',
      },
      {
        label: 'Centrifuge forum: HT2DRP redemptions (Oct 2023)',
        url: 'https://gov.centrifuge.io/t/harbor-trade-credit-series-2-ht2drp-redemptions-issue/5798',
      },
      {
        label: 'Centrifuge forum: HTC2 redemption status (Mar 2026)',
        url: 'https://gov.centrifuge.io/t/htc2-redemption-status/7361',
      },
    ],
    verifiedAt: VERIFIED_DEC_15,
    productSlugs: [],
    curators: [],
    morphoVaults: [],
    providers: ['centrifuge'],
  },
  {
    id: 'centrifuge-consolfreight-default',
    date: '2023-08-25',
    title: 'ConsolFreight warns of losses in its Centrifuge pool',
    summary:
      "ConsolFreight warned of a significant risk of total or partial loss on amounts owed by its borrowers Hanhwa Australia and Hanwha New Zealand. The Series 4 pool's exposure to the two was 1,792,471 DAI (as stated by ConsolFreight).",
    impact:
      'MakerDAO had lent $1.84 million of DAI to the $2.7 million pool (CoinDesk). A realised loss is not stated.',
    status:
      'An Australian court rejected its subpoena request on May 27, 2024. ConsolFreight later said it would stop legal action unless another party took over within 30 days (as stated by ConsolFreight). The final recovery is not verified.',
    sources: [
      {
        label: 'Centrifuge forum: ConsolFreight notice (Aug 25, 2023)',
        url: 'https://gov.centrifuge.io/t/consolfreight-cf4-pool-update-august-2023-important-notice/5674',
      },
      {
        label: 'CoinDesk: default puts MakerDAO investment at risk',
        url: 'https://www.coindesk.com/markets/2023/08/25/default-of-tokenized-loans-on-centrifuge-puts-makerdaos-investment-at-risk',
      },
      {
        label: 'Centrifuge forum: ConsolFreight legal updates',
        url: 'https://gov.centrifuge.io/t/legal-proceedings-update-consolfreight-pilot-llc-vs-hanhwa-ceo/5802',
      },
    ],
    verifiedAt: VERIFIED_DEC_15,
    productSlugs: [],
    curators: [],
    morphoVaults: [],
    providers: ['centrifuge'],
  },
  {
    id: 'neutrl-nusd-redemption-pause',
    date: '2026-08-13',
    title: 'Neutrl pauses NUSD redemptions, then opens them at an on-chain rate of 0.51',
    summary:
      "Neutrl paused NUSD minting and redemptions on Aug 13, 2026. It said the cause was a strategy position that affected reserve liquidity, not a hack or code vulnerability (as stated by Neutrl, per crypto.news). Upshift's K3 Neutrl NUSD Vault is denominated in NUSD.",
    impact:
      "About $53.6M of NUSD was in circulation (Cointelegraph), against about $27M of liquid assets disclosed by Aug 28 (crypto.news). Upshift's API shows the vault's assets per share at 1.0293 NUSD on Aug 13 and 0.7702 NUSD on Oct 16, 2026, with no readings in between. The cause of that fall is not stated.",
    status:
      'Neutrl opened redemptions on Sep 17, 2026, at a contract rate read on-chain as 0.51, with the window expected to stay open until Nov 14 (crypto.news). Later recoveries are not verified.',
    sources: [
      {
        label: 'Cointelegraph: Neutrl pauses NUSD redemptions',
        url: 'https://cointelegraph.com/news/neutrl-pauses-nusd-redemptions-over-undisclosed-reserve-issue',
      },
      {
        label: 'crypto.news: Neutrl halts NUSD redemptions',
        url: 'https://crypto.news/neutrl-halts-nusd-redemptions-over-reserve-concerns/',
      },
      {
        label: 'crypto.news: Neutrl opens NUSD redemptions',
        url: 'https://crypto.news/neutrl-opens-nusd-redemptions-as-contract-reads-0-51/',
      },
      {
        label: 'Upshift API: K3 Neutrl NUSD Vault',
        url: 'https://api.augustdigital.io/api/v1/tokenized_vault/0xaeeb2fb279a5aa837367b9d2582f898a63b06ca1',
      },
    ],
    verifiedAt: VERIFIED_DEC_15,
    productSlugs: ['upshift-1-0xaeeb2fb279a5aa837367b9d2582f898a63b06ca1'],
    productReasons: {
      'upshift-1-0xaeeb2fb279a5aa837367b9d2582f898a63b06ca1':
        'Listed here because the vault is denominated in NUSD (Upshift API). The articles on Neutrl do not name the vault.',
    },
    curators: [],
    morphoVaults: [],
    providers: ['upshift'],
  },
  {
    id: 'aave-wsteth-capo-liquidations',
    date: '2026-03-10',
    title: 'Aave oracle configuration error liquidates about 10,938 wstETH across 34 accounts',
    summary:
      "A misaligned update to Aave's CAPO risk oracle put the wstETH/stETH rate cap about 2.85% below the market rate on Aave V3 Ethereum Core and Prime, which triggered liquidations in E-Mode positions (as stated by Chaos Labs, which operated the oracle).",
    impact:
      'About 10,938 wstETH was liquidated across 34 accounts, $26M in liquidation volume, and Aave took no bad debt (as stated by Chaos Labs). TokenLogic itemised user losses as 382.76 ETH of oracle profit and 129.72 ETH of liquidation bonus.',
    status:
      'Chaos Labs stated the oracle was realigned. On Mar 11, 2026, TokenLogic proposed a 513.19 ETH allowance from the Aave treasury to refund affected users, and on Mar 12 it put the net cost to the DAO at 316.94 WETH after recoveries. Completion of the refunds is not verified.',
    sources: [
      {
        label: 'Aave governance: wstETH post-mortem by Chaos Labs (Mar 10, 2026)',
        url: 'https://governance.aave.com/t/post-mortem-exchange-rate-misallignment-on-wsteth-core-and-prime-instances/24269',
      },
      {
        label: 'Aave governance: user reimbursement proposal (Mar 11, 2026)',
        url: 'https://governance.aave.com/t/direct-to-aip-wsteth-capo-oracle-incident-user-reimbursement/24275',
      },
      {
        label: 'The Block: Aave oracle glitch',
        url: 'https://www.theblock.co/post/393121/aave-oracle-glitch-wsteth',
      },
    ],
    verifiedAt: VERIFIED_DEC_15,
    productSlugs: [],
    curators: [],
    morphoVaults: [],
    providers: [],
  },
  {
    id: 'compound-deusd-withdrawal-pause',
    date: '2025-11-04',
    dateNote: 'Date of the pause recommendation; the pause was confirmed as executed on Nov 5.',
    title: 'Compound pauses withdrawals in three Ethereum stablecoin markets over deUSD collateral',
    summary:
      'Gauntlet recommended pausing withdrawals and new borrows in the Ethereum USDC, USDS and USDT markets of Compound V3, which accepted deUSD and sdeUSD as collateral. It observed sdeUSD at $0.86 while the oracle still showed $1.06 (as stated by Gauntlet).',
    impact:
      "Suppliers and borrowers could not withdraw during the pause; deposits and repayments stayed open. The Compound Foundation put the protocol's exposure to deUSD and sdeUSD positions at $15,568,062. No loss to suppliers is stated.",
    status:
      'The USDC and USDS markets were unpaused by Nov 6, 2025, and Gauntlet said all three were operating normally on Nov 13. Elixir later agreed to a payment, did not make it, and on Apr 16, 2026 purported to rescind the agreement (as stated by the Compound Foundation). On Dec 10, 2026, the Foundation reported receiving 8 million USDC under a settlement, for a total recovery of about $8.69 million.',
    sources: [
      {
        label: 'Compound forum: pausing the Ethereum USDC, USDS and USDT markets',
        url: 'https://www.comp.xyz/t/gauntlet-pausing-ethereum-usdc-usds-and-usdt-comets/7326',
      },
      {
        label: 'Compound forum: financial update, Elixir exposure',
        url: 'https://www.comp.xyz/t/financial-update/7653',
      },
      {
        label: 'Compound Foundation: Elixir recovery update (Apr 19, 2026)',
        url: 'https://www.comp.xyz/t/update-elixir-funds-recovery-kelp-dao-exploit/7741',
      },
      {
        label: 'Compound Foundation: November 2026 update, Elixir settlement',
        url: 'https://www.comp.xyz/t/8335',
      },
    ],
    verifiedAt: VERIFIED_DEC_15,
    productSlugs: [],
    curators: [],
    morphoVaults: [],
    providers: [],
  },
  {
    id: 'aave-compound-tbtc-freeze',
    date: '2026-10-30',
    dateNote: "Date Threshold's app stopped taking redemption requests. Aave froze tBTC on Oct 31.",
    title: 'Aave freezes tBTC and Compound cuts its limits while tBTC redemptions are paused',
    summary:
      "Threshold Network paused tBTC redemptions on Oct 30, 2026 (CryptoSlate). Aave's guardian froze tBTC on Aave V3 Ethereum Core at 10:01 UTC on Oct 31. Compound set tBTC limits to 0 in six markets through proposals executed on Nov 7 and 8 (as stated by Gauntlet).",
    impact:
      'About 1,760 tBTC ($136.6M) was supplied on Aave at the time (CryptoSlate). On Compound, 72 accounts supplied 101.2 tBTC, about $7.8M (as stated by Gauntlet). Holders could not redeem for BTC through the app for 11 days. Threshold stated that tBTC stayed fully backed and that no funds were lost (per CryptoSlate).',
    status:
      "Redemptions reopened on Nov 10, 2026 (CryptoSlate). No source read here states that Aave lifted its tBTC freeze. Later status of Compound's limits is not verified.",
    sources: [
      {
        label: "Aave governance: tBTC pause, Aave's response (Oct 31, 2026)",
        url: 'https://governance.aave.com/t/25965',
      },
      { label: 'Compound forum: tBTC risk parameter update', url: 'https://www.comp.xyz/t/8220' },
      {
        label: 'CryptoSlate: redemption freeze and the Aave market (Nov 1, 2026)',
        url: 'https://cryptoslate.com/bitcoin-redemption-freeze-puts-136-million-aave-market-under-scrutiny/',
      },
      {
        label: "CryptoSlate: Threshold's 11-day redemption freeze",
        url: 'https://cryptoslate.com/thresholds-11-day-bitcoin-redemption-freeze-exposes-a-hidden-risk-in-btc-backed-tokens/',
      },
      {
        label: 'Cointelegraph: Aave reserve stays frozen (Nov 9, 2026)',
        url: 'https://cointelegraph.com/news/tbtc-bridge-resumes-aave-120m-reserve-frozen',
      },
    ],
    verifiedAt: VERIFIED_DEC_15,
    productSlugs: [],
    curators: [],
    morphoVaults: [],
    providers: [],
  },
  {
    id: 'penpie-exploit-pendle-pause',
    date: '2024-09-03',
    title: 'Pendle pauses all contracts after Penpie is exploited for about $27.3M',
    summary:
      'Penpie, an independent protocol built on Pendle, was first attacked at 18:23 UTC. Pendle paused all of its contracts at 18:45 UTC and said the vulnerability was specific to Penpie (as stated by Pendle).',
    impact:
      'About $27.3M was taken from Penpie (The Block). Pendle stated that the pause protected about $105M on Penpie. Principal tokens used as collateral elsewhere could not be liquidated during the pause (as stated by Pendle).',
    status:
      'Pendle unpaused its contracts at 00:50 UTC on Sep 4, 2024 (as stated by Pendle). Penpie was still paused when The Block reported on Sep 4; later recovery is not verified.',
    sources: [
      {
        label: 'Pendle on X: post-mortem (Sep 4, 2024)',
        url: 'https://x.com/pendle_fi/status/1831168623634993402',
      },
      {
        label: 'The Block: Pendle and the Penpie hack',
        url: 'https://www.theblock.co/amp/post/314616/pendle-says-it-saved-105-million-that-could-have-been-further-drained-amid-penpie-hack',
      },
    ],
    verifiedAt: VERIFIED_DEC_15,
    productSlugs: [],
    curators: [],
    morphoVaults: [],
    providers: [],
  },
  {
    id: 'ember-hbtc-deribit-outage',
    date: '2026-11-20',
    dateNote:
      'The day of the exchange outage. The hBTC share price was lowered later, in the daily prices of Dec 4 and Dec 8, 2026.',
    title: 'hBTC vault on Ember loses about 15% after a Deribit outage',
    summary:
      'Hilbert Group states that Deribit was down for more than three hours during a sharp fall in bitcoin on Nov 20, 2026, and that the options part of its BTC Basis+ strategy could not be hedged meanwhile. The hBTC vault (Syntetika, on Ember) was invested in that strategy. Its share price in Ember’s API fell from 1.0086 to 0.9685 cbBTC on Dec 4 and to 0.8578 cbBTC on Dec 8, 14.96% in total.',
    impact:
      'Hilbert estimates BTC Basis+ was down 16.5% gross for November, about 13 percentage points of it from the outage (unaudited, as stated by Hilbert). It states that all fund assets are safe and accounted for and that its other strategies were positive in November. One investor asked on Nov 27 to withdraw 153.9 BTC through Syntetika (as stated by Hilbert); Syntetika later stated that Tulipa, the vault’s curator, withdrew its redemption request and stays invested. The size of the loss to hBTC holders in BTC is not stated.',
    status:
      'Hilbert claimed full compensation from Deribit; Syntetika wrote on Dec 7 that nothing is confirmed yet. Syntetika announced that the vault moves from BTC Basis+ to another Hilbert strategy, Enigma BTC, at the Dec 15 valuation, and that the move does not reverse the November loss. Whether the move has completed is not verified. No statement by Ember was found.',
    sources: [
      {
        label: 'Hilbert Group: Deribit outage update (Nov 30, 2026)',
        url: 'https://www.hilbert.group/press-releases/hilbert-group-update-deribit-outage-hits-one-strategy-all-other-strategies-positive',
      },
      {
        label: 'Syntetika: update regarding BTC Basis+ (hBTC) (Dec 3, 2026)',
        url: 'https://syntetika.io/blog/update-regarding-btc-basis-hbtc',
      },
      {
        label: 'Syntetika: the hBTC vault is moving to Enigma BTC (Dec 7, 2026)',
        url: 'https://syntetika.io/blog/the-hbtc-vault-is-moving-to-enigma-btc',
      },
      {
        label: 'Ember API: daily share price of hBTC',
        url: 'https://vaults.api.prod.ember.so/api/v2/vaults/share-price-history/75142b34-9345-48b3-80e5-765b81e75302?limit=400',
      },
    ],
    verifiedAt: VERIFIED_DEC_16,
    productSlugs: ['ember-hbtc'],
    curators: [
      {
        name: 'Hilbert',
        match: ['Hilbert'],
        note: 'Hilbert states that its other strategies were positive in November.',
      },
      { name: 'Tulipa Capital', match: ['Tulipa Capital', 'Tulipa'] },
    ],
    morphoVaults: [],
    providers: ['ember'],
  },
  {
    id: 'idle-euler-exploit-2023',
    date: '2023-03-13',
    title:
      'Idle, now Pareto, pauses its older Best Yield and Yield Tranche vaults after the Euler exploit',
    summary:
      'On Mar 13, 2023 an attacker drained Euler Finance with a flash loan attack, about $196 million per Cointelegraph. Idle Finance, whose credit vaults were later renamed Pareto, had funds in Euler through its Best Yield vaults and Yield Tranches. Cointelegraph reports that Idle paused all Best Yield vaults and Yield Tranches related to Euler and puts its loss at around $5.9 million in tokens, at Mar 13 ETH and euro prices.',
    impact:
      'These were Idle’s older yield products. The Pareto credit vaults listed on this site are epoch-based credit facilities that were not part of them; this entry is here because Pareto is the successor of the Idle brand, not because a listed vault was affected.',
    status:
      'Cointelegraph reports that on Apr 4, 2023 Euler announced that the total possible recovery of the stolen funds had been reached. How much of Idle’s exposure was restored is not verified here.',
    sources: [
      {
        label:
          'Cointelegraph: Euler attack causes locked tokens losses in 11 DeFi protocols (Mar 13, 2023)',
        url: 'https://cointelegraph.com/news/euler-attack-causes-locked-tokens-losses-in-11-defi-protocols-including-balancer',
      },
      {
        label: 'Cointelegraph: Euler Labs hacker returns all of the recoverable funds, timeline',
        url: 'https://cointelegraph.com/news/euler-labs-hacker-returns-all-of-the-recoverable-funds-timeline',
      },
    ],
    verifiedAt: VERIFIED_DEC_16,
    productSlugs: [],
    curators: [],
    morphoVaults: [],
    providers: ['pareto'],
  },
  {
    id: 'wildcat-kinto-phoenix-default',
    date: '2025-09-08',
    dateNote:
      'The date of The Block’s report of the default; the market’s own delinquency flag was set on 2025-09-30 (on-chain read).',
    title: 'Wildcat records its first default: the Kinto Phoenix Facility',
    summary:
      'Kinto, an Ethereum layer 2, shut down after an exploit that drained $1.55 million from its lending pools over the summer of 2025 (as reported by The Block). Wildcat said the shutdown was the first default on its platform, in the Kinto Phoenix Facility market.',
    impact:
      'Kinto’s founder stated that Phoenix lenders will recover 76% of their loan principal from remaining foundation assets, and Wildcat backed that up (as reported by The Block). Wildcat stated the loss is limited to the Phoenix Facility, with no risk of contagion or haircut for any other lender to any other borrower. The market is a fixed-term market with USDC as its asset. On chain, the market’s delinquency flag has been set since 2025-09-30 07:27 UTC and has not been cleared, and its supply of market tokens, the amount the contract still states as owed to lenders, was about $1.6M on 2026-12-16. The 76% payout is not visible in those totals.',
    status:
      'Delinquent on chain at our latest read. No payout beyond what the market contract shows was verified.',
    sources: [
      {
        label: 'The Block: Wildcat says Kinto default poses no risk of contagion (2025-09-08)',
        url: 'https://www.theblock.co/post/369879/crypto-lending-protocol-wildcat-says-kinto-default-poses-no-risk-of-contagion-for-outstanding-loans',
      },
      {
        label: 'Protos: Kinto shutdown prompts first haircut for Wildcat lenders',
        url: 'https://protos.com/defi-default-kinto-shutdown-prompts-first-haircut-for-wildcat-lenders',
      },
    ],
    verifiedAt: '2026-12-16',
    productSlugs: ['wildcat-1-0x262dd546703760adda0c06279508e04bd1f60dee'],
    curators: [],
    morphoVaults: [],
    providers: ['wildcat'],
  },
  {
    id: 'echo-ebtc-exploit-curvance-market-paused',
    date: '2026-05-18',
    title: 'Echo eBTC mint exploit on Monad; Curvance pauses its eBTC market',
    summary:
      'Echo Protocol, a bitcoin DeFi protocol, was exploited on Monad on May 18, 2026: an attacker minted 1,000 eBTC, deposited 45 eBTC on Curvance as collateral and borrowed about 11.29 WBTC, worth roughly $867,700 at the time (The Block, citing onchain analysts). Echo said a compromised admin key hit its Monad deployment (as stated by Echo, per The Block). Curvance said its isolated market design shielded its other markets, that there was no indication of any compromise of its smart contracts, and that it paused the affected eBTC market as a precaution (as stated by Curvance, per The Block). On-chain, the redemption and liquidation switches of the eBTC | WBTC market manager first read as paused at Monad block 75,486,378, 2026-05-18 22:19:09 UTC (our bisection of archive reads between blocks 70,000,000 and today; it assumes the switches were not flipped back and forth in between).',
    impact:
      'Monad co-founder Keone Hon stated that about $816,000 appears to have been stolen (as stated, per The Block). The sources do not state whether Curvance lenders lost money, and we do not claim bad debt. Read from the chain on 2026-12-16: the market’s cWBTC token has 32.4651 of its 32.4659 WBTC deposited borrowed out, and its ceBTC token holds 551.33 of the 554.49 eBTC in existence, valued at the market oracle’s price.',
    status:
      'Echo said it regained control of the keys and burned the 955 eBTC the attacker still held (as stated by Echo, per The Block). As of 2026-12-16 the eBTC | WBTC market still reads redemptions and liquidations paused on-chain, and this site keeps it out of its headline supply, routes and leverage rows.',
    sources: [
      {
        label: 'The Block: BTCFi protocol Echo exploited, targeting eBTC market on Monad',
        url: 'https://www.theblock.co/news/ecosystems/2026-05-18-echo-protocol-monad-exploit-401771',
      },
      {
        label: 'Curvance docs: Monad contract addresses (eBTC | WBTC market)',
        url: 'https://docs.curvance.com/app/protocol-overview/monad-contract-addresses',
      },
    ],
    verifiedAt: VERIFIED_DEC_16,
    productSlugs: [],
    curators: [],
    morphoVaults: [],
    providers: ['curvance'],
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

/**
 * When each provider was last searched for incidents. A provider in this list with no entry above
 * was checked and nothing documented was found; a provider missing here was never checked, and
 * provider-coverage.test.ts fails. Update the date after each review, not before.
 */
export const INCIDENT_REVIEWS: Record<(typeof PROVIDER_IDS)[number], string> = {
  midas: VERIFIED,
  accountable: VERIFIED,
  morpho: VERIFIED,
  avant: VERIFIED_DEC_15,
  atoma: VERIFIED,
  lagoon: VERIFIED_DEC_15,
  euler: VERIFIED_DEC_15,
  kamino: VERIFIED,
  upshift: VERIFIED_DEC_15,
  nest: VERIFIED_DEC_15,
  ember: VERIFIED_DEC_16,
  pareto: VERIFIED_DEC_16,
  concrete: VERIFIED_DEC_16,
  // Searched 2026-12-18 (Blockhouse, its vault, Royco, Pareto since Dec 16, Keyring): nothing found.
  // The market is Royco Day, not Dawn: Royco's Dawn recovery-shortfall note does not apply.
  blockhouse: VERIFIED_DEC_18,
  sky: VERIFIED_DEC_15,
  ethena: VERIFIED_DEC_15,
  spark: VERIFIED_DEC_15,
  maple: VERIFIED_DEC_15,
  fluid: VERIFIED_DEC_15,
  circle: VERIFIED_DEC_15,
  centrifuge: VERIFIED_DEC_15,
  tydro: VERIFIED,
  wildcat: VERIFIED_DEC_16,
  curvance: VERIFIED_DEC_16,
};
