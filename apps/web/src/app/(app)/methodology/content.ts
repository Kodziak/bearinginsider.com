/**
 * The prose of the methodology page, built from the constants the code runs on, so the page and
 * llms-full.txt say the same thing and a changed threshold changes the text. The metric dictionary
 * itself lives in packages/core/src/metrics.ts.
 *
 * Adding a provider: give it an entry in CATEGORY_RULES (how its products get a category) and, if
 * it has a 30-day APY, in HOUSE_APY_INPUTS. Its data sources come from PROVIDERS in lib/providers.ts
 * and its tracked changes from PROVIDER_EVENT_COVERAGE in core; methodology.test.ts fails while a
 * provider in PROVIDERS has no category rule.
 */
import {
  CONCRETE_CHECKED_AT,
  CONCRETE_DOCS,
  CONCRETE_NOT_READ,
  APY_DROP_CONFIRM_SNAPSHOTS,
  APY_DROP_MIN_PP,
  APY_DROP_MIN_RELATIVE,
  DEFAULT_TOLERANCE_DAYS,
  DERIVED_WINDOW_DAYS,
  EVENT_COVERAGE,
  EVENT_SOURCES,
  MORPHO_MARKET_EXIT_SHARE,
  MORPHO_MARKET_MIN_SHARE,
  NAV_DEDUPE_WINDOW_MS,
  NAV_DROP_INCIDENT_PCT,
  NAV_HIGH_MIN_BELOW,
  NAV_HIGH_WINDOW_DAYS,
  NAV_OUTLIER_FACTOR,
  NAV_SETUP_ROUNDS,
  PROVIDER_EVENT_COVERAGE,
  SHARE_PRICE_DROP_MIN,
  TRACKING_HOLDBACK_MS,
  ONCHAIN_PRODUCTS,
  ONCHAIN_VAULTS_CHECKED_AT,
} from '@bearing/core';
import {
  ACCOUNTABLE_CATEGORY_SOURCE,
  ATOMA_CATEGORY_SOURCE,
  AVANT_CATEGORY_SOURCE,
  EULER_CATEGORY,
  EULER_CATEGORY_SOURCE,
  KAMINO_CATEGORY,
  KAMINO_CATEGORY_SOURCE,
  LAGOON_CATEGORY_SOURCE,
  LAGOON_STRATEGY_CATEGORY,
  MIDAS_CATEGORY_SOURCE,
  NEST_API_CATEGORY_SOURCE,
  EMBER_CATEGORY_SOURCE,
  EMBER_STRATEGY_CATEGORY,
  PARETO_CATEGORY_SOURCE,
  BLOCKHOUSE_CATEGORY,
  BLOCKHOUSE_CATEGORY_SOURCE,
  EMBER_VAULT_CATEGORY,
  WILDCAT_CATEGORY,
  WILDCAT_CATEGORY_SOURCE,
  NEST_CATEGORY_SOURCE,
  NEST_VAULT_CATEGORY,
  PRODUCT_CATEGORY,
  PRODUCTS,
  UPSHIFT_CATEGORY_SOURCE,
  UPSHIFT_PUBLIC_TYPE_CATEGORY,
  type Category,
  type Provider,
} from '@bearing/registry';
import { asOfLabel } from '@/lib/as-of';
import { TVL_FLOOR_USD } from '@/lib/floor';
import { CATEGORY_LABEL } from '@/lib/format';
import {
  HOUSE_MAX_AGE_MS,
  HOUSE_MAX_DAYS,
  HOUSE_MIN_DAYS,
  NET_APY_METHOD_LABEL,
  NET_APY_METHOD_NOTE,
  NET_APY_METHOD_ORDER,
} from '@/lib/house-apy';
import { MIN_CATEGORY_PRODUCTS } from '@/lib/overview';
import { PROVIDER_ORDER, PROVIDERS } from '@/lib/providers';
import { equitiesSection, incidentCoverageEntries } from './sections/equities';
import { marketsSection } from './sections/markets';
import { leveragedSection, returnsSection, riskNoteEntries, yieldSection } from './sections/vaults';

export interface Link {
  /** A site path (/providers/midas) or an absolute URL for an outside source. */
  href: string;
  label: string;
}

export interface Entry {
  title: string;
  body: string;
  list?: string[];
  links?: Link[];
  /** Shown closed on the page, title only, for long per-provider detail. */
  collapsed?: boolean;
}

export interface Section {
  id: string;
  title: string;
  lead: string;
  entries: Entry[];
}

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/** A ratio as a percent: 0.0001 -> "0.01%". */
export const ratioPct = (r: number) => `${Number((r * 100).toFixed(4))}%`;
const days = (ms: number) => `${Number((ms / DAY_MS).toFixed(2))} days`;
const hours = (ms: number) => `${Number((ms / HOUR_MS).toFixed(2))} hours`;
const usd = (n: number) => (n >= 1000 ? `$${n / 1000}K` : `$${n}`);
const providerName = (p: string) => PROVIDERS[p as Provider]?.name ?? p;
const listText = (xs: string[]) =>
  xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;
const checked = (iso: string) => `checked ${asOfLabel(`${iso}T00:00:00Z`)}`;

export const INTRO =
  'This page explains what each number on BearingInsider means, where it comes from and when we hold it back. It starts with the rules that apply everywhere, then the 30-day APY we rank by, the yield breakdown and returns, lending markets, leveraged yield and tokenized equities, how products get a category, where the data comes from and how incidents and changes are recorded. The dictionary at the end defines every metric one by one.';

/* ------------------------------------------------------------------------------------------ *
 * In short
 * ------------------------------------------------------------------------------------------ */

const PRINCIPLES: Entry[] = [
  {
    title: 'Facts only',
    body: 'We show what a source reported, or what we compute from it by a rule written on this page. Nothing is estimated to fill a gap, and nothing is rated, scored or called safe or risky.',
  },
  {
    title: 'Sources here, read times in one place',
    body: 'This page says where each figure comes from and how it is computed; product pages link here instead of repeating it. A figure built from several inputs is as old as its oldest input.',
  },
  {
    title: 'No interpolation',
    body: 'A missing day stays missing, and the chart or table says so. We never draw a line between two points to suggest a value we did not observe.',
  },
  {
    title: 'Coverage gating',
    body: 'On-chain numbers that depend on history stay hidden until our indexer has read the whole history of the product. A half-read history would show drops that never happened.',
  },
  {
    title: 'Listed products',
    body: `Tables list a product when its measured TVL is at least ${usd(TVL_FLOOR_USD)}, or when its TVL is not known yet, so nothing is hidden silently. Totals include the smaller products too, as their own row.`,
  },
  {
    title: 'Measured TVL by provider, chain or category',
    body: `The overview splits Vault TVL by provider, chain or category, so its rows add up to the same total: the listed products plus those under ${usd(TVL_FLOOR_USD)} as their own row. A provider is one with at least one listed product; a lending market such as Tydro is not one, and supply to the lending markets we read is not included, because it is lending supply, not a product. A listed product with no TVL yet is counted in its row and adds nothing to it. Products deployed on several chains report one TVL figure, so they sit in a multi-chain row.`,
  },
  {
    title: 'Versioned definitions',
    body: 'A definition changes only with a new methodology version and a changelog entry, so a number can be traced to the rule that produced it.',
  },
];

/* ------------------------------------------------------------------------------------------ *
 * The 30-day APY
 * ------------------------------------------------------------------------------------------ */

/** Where a product's 30-day APY is measured from. A provider with a share price series adds a line. */
export const HOUSE_APY_INPUTS: { provider: Provider; from: string }[] = [
  { provider: 'midas', from: 'the NAV Midas posts on-chain in its price feeds' },
  { provider: 'morpho', from: 'the vault share price we read on-chain' },
  {
    provider: 'atoma',
    from: 'convertToAssets of 1e18 share units on the vault contract, read at the block nearest 30 days back and now on an archive node, annualised from the two blocks’ timestamps. The daily series behind the chart is the same read (with totalAssets) at the last block of each UTC day since the contract was deployed. Deposit cap, pause state, fees and the withdrawal epoch are contract reads too. Only what no contract holds is Atoma’s API: venue points and their daily return, venue balances and margin of the off-chain positions, idle funds, depositor count and Atoma’s stated APR',
  },
  {
    provider: 'accountable',
    from: 'convertToAssets of one share on the share contract, read every hour, against our daily on-chain reading about 30 days earlier (from the first day with shares for a younger vault). TVL is the share supply times that price; the vault list comes from Accountable’s vault-factory logs, capacity, fees and terms from the loan and its FeeManager, names, borrowers and incentives from Accountable’s API, and a vault with fewer than seven days of our readings keeps Accountable’s net APY',
  },
  {
    provider: 'euler',
    from: 'convertToAssets of one share, read on-chain at 00:00 UTC each day',
  },
  {
    provider: 'upshift',
    from: 'the vault’s share price, read on-chain at the last block of each UTC day for vaults on Ethereum, Monad and Base (total assets over share supply for a tokenized vault, convertToAssets of one share for a lending pool), 120 days back through archive nodes; none while the price has not changed over the window. Vaults on other chains keep Upshift’s figure. Total assets, caps, pauses, the withdrawal lag and the fees are read from the contract too; the vault list, names, strategists, rewards and the KYC flag are Upshift’s API, because the vaults come from several deployer contracts and no one factory or registry lists them',
  },
  {
    provider: 'lagoon',
    from: 'convertToAssets of one share on the vault contract at its latest valuation, against the price at the valuation at or before 30 days before it (valuation times are lastFeeTime, read on-chain), compounded over the days between the two, so the window is never shorter than 30 days (a younger vault starts at its first valuation) and a markdown inside it is never skipped; Lagoon’s own figure when the two valuations are under seven days apart, none when the curator turned annualisation off in Lagoon. Fees, pending requests, the high-water mark and the roles are read from the contract too; the vault list, curator names, category and incentives are Lagoon’s API',
  },
  {
    provider: 'kamino',
    from: 'the tokens one share redeems for, read from the vault and its Kamino Lend reserves on Solana at the first hourly read of each UTC day; days before the move to chain reads in December 2026 are the points Kamino’s API reported, kept because public Solana RPCs serve no past account state. Holders (owners of a non-zero share balance or of a stake in the vault’s farm, from the token accounts and the farm’s user accounts) and the farm reward APY (the farm account’s current reward rate a year, at the reward token’s price stored on a Kamino Lend reserve, over the value of the shares staked) are read on Solana too. Kamino’s own APY windows, the vault incentive APY and the reserve reward APYs stay Kamino’s API: the reserve rewards are paid off-chain, and the incentive farm is found through a list Kamino keeps',
  },
  {
    provider: 'nest',
    from: 'the accountant’s rate on Plume at the end of each UTC day, rebuilt from its rate updates read on-chain (120 days; earlier days as Nest’s API reports them). Which Nest vaults exist, with their accountants and tellers, is read from the logs of the CreateX deployer Nest uses on Plume, keeping only contracts whose creation was sent by Nest’s deployer accounts, and an accountant only when its authority is the vault’s own; our registry, or Nest’s public list, says which of them are listed. Vaults Nest’s public list does not include but Nest’s deployers created are listed from the chain under the same rules (TVL floor, posted share count, holdings in other Nest vaults counted once); for them the chains a share is on are the chains we read where the token has a contract, and holders, targets and the liquidity schedule are not stated. TVL is the share count across all chains that Nest’s updater posts on Plume with each rate update, times the rate, in USD; Nest’s API figure when no count was posted in the last 7 days. Holdings in other Nest vaults are the vault’s share balances on Plume, Ethereum and Monad at the held vault’s rate. Target composition, holders, deposit assets, the chains a share is on and the liquidity schedule are Nest’s API',
  },
  {
    provider: 'concrete',
    from: 'convertToAssets of one share on the vault contract, read on-chain at the last block of each UTC day; none while the price has not changed for 30 days or fewer than 30 days are stored (Stable has no archive node, so its days start at our first read)',
  },
  {
    provider: 'ember',
    from: 'the vault’s share price in the deposit coin, read on-chain at the last block of each UTC day from the rate its manager sets (one share is 1e18 ÷ rate), on Ethereum, Monad or Base where the vault is deployed there, 120 days back; a vault only on Sui or Pharos uses the daily share price Ember’s API reports. None while the price has not changed for 30 days. Total assets, the cap, pauses, the management fee and the redemption fee are read from the contracts and, on Sui, from the vault objects (supply ÷ rate, in 1e9 there) through Sui’s public GraphQL service; a Sui vault counts only when Ember’s package announced it (VaultCreatedEvent). Which vaults exist on Ethereum, Monad and Base is read from their VaultCreated logs, kept when an Ember account created the vault or it runs Ember’s vault code; one Ember’s API does not list is not listed here. Names and managers are our registry’s, else the contract’s name(). Whether a vault is live, the performance fee, the withdrawal period, the target, the depositor count and the proof of capital are Ember’s API: they have no getter',
  },
  {
    provider: 'pareto',
    from: 'tranchePrice of the AA token on the vault contract, read on-chain at the last block of each UTC day; none while the price has not changed for 30 days (it steps when an epoch settles). The stated rate, getApr, is shown apart and is before the performance fee',
  },
  {
    provider: 'blockhouse',
    from: 'tranchePrice of the Bedrock vault’s share token, and convertToAssets (USDC NAV per token) of each Royco tranche, read on-chain at the last block of each UTC day since the contracts were deployed; none while the price has not changed for 30 days (it steps when a cycle settles). Blockhouse’s stated APYs are not used',
  },
  {
    provider: 'wildcat',
    from: 'the market’s scale factor, read on-chain once a day from our own reads; none until about 30 days are stored, and none while a market is closed or delinquent',
  },
  { provider: 'sky', from: 'convertToAssets of one sUSDS, read on-chain at 00:00 UTC each day' },
  { provider: 'ethena', from: 'convertToAssets of one sUSDe, read on-chain at 00:00 UTC each day' },
  {
    provider: 'spark',
    from: 'convertToAssets of one share, read on-chain at 00:00 UTC each day',
  },
  {
    provider: 'maple',
    from: 'convertToAssets of one pool share, read on-chain at 00:00 UTC each day',
  },
  {
    provider: 'fluid',
    from: 'convertToAssets of one fToken, read on-chain at 00:00 UTC each day; any Fluid reward programme is paid into that price, so this one includes it',
  },
  {
    provider: 'circle',
    from: 'the USYC price in its on-chain oracle, dated by the oracle’s own updates',
  },
  {
    provider: 'centrifuge',
    from: 'the share price the Centrifuge vault answers on-chain, read at 00:00 UTC each day',
  },
];

export const HOUSE_APY_SUMMARY = `The realised change of a product’s own share price or NAV over about 30 days (${HOUSE_MIN_DAYS} to ${HOUSE_MAX_DAYS} days between the two readings, the newer one at most ${days(HOUSE_MAX_AGE_MS)} old), compounded to a year, after the fees taken in that price, rewards not included.`;

function apySection(): Section {
  return {
    id: 'apy',
    title: 'The 30-day APY',
    lead: 'Providers measure yield in different ways: some report the rate paid right now, some a 7-day average, some a figure we cannot check. To compare products fairly we rank them by one number we measure the same way for all of them.',
    entries: [
      {
        title: 'What it is',
        body: `${HOUSE_APY_SUMMARY} It says what a holder earned, not what they will earn.`,
      },
      {
        title: 'How it is computed',
        body: `APY = (price at the end ÷ price at the start) ^ (365 ÷ days between the two) − 1. The start is the latest daily reading on or before 30 days before the end, at most ${DEFAULT_TOLERANCE_DAYS} days earlier. If there is no reading in that range, or the window is shorter than ${HOUSE_MIN_DAYS} or longer than ${HOUSE_MAX_DAYS} days, or the newer reading is more than ${days(HOUSE_MAX_AGE_MS)} old, the product has no 30-day APY.`,
      },
      {
        title: 'Where the prices come from',
        body: 'Each product is measured from its own price series:',
        list: HOUSE_APY_INPUTS.map((i) => `${providerName(i.provider)}: ${i.from}.`),
      },
      {
        title: 'Products without one',
        body: 'A product with no series like this has no 30-day APY: Avant, whose figure is a 7-day window, Upshift vaults on chains we do not read, and any product that is too young or whose price has stopped updating. They keep their provider’s figure and are left out of rankings and medians.',
      },
      {
        title: 'What uses it',
        body: `Rankings, the “highest APY” list, the median on the Overview, the category chart and the APY column of the vault tables. Medians count listed products with a measured TVL of at least ${usd(TVL_FLOOR_USD)}. A category’s median is drawn only when at least ${MIN_CATEGORY_PRODUCTS} of its products have a 30-day APY; Other mixes kinds of yield and is never drawn.`,
        links: [
          { href: '/overview', label: 'Overview' },
          { href: '/vaults', label: 'Vaults' },
        ],
      },
      {
        title: 'The provider’s own figure',
        body: 'Every product also shows the APY its provider reports, under Reported, with a badge that says how it is measured. It is never ranked against figures measured another way.',
        list: NET_APY_METHOD_ORDER.map(
          (m) => `${NET_APY_METHOD_LABEL[m]}: ${NET_APY_METHOD_NOTE[m]}`,
        ),
      },
      {
        title: 'Flags',
        body: `A product whose latest share price or NAV is more than ${ratioPct(NAV_HIGH_MIN_BELOW)} below its ${NAV_HIGH_WINDOW_DAYS}-day high is marked with the size and date of that fall. It stays in TVL rankings and medians and is left out of rankings by APY, because its trailing APY annualises a move from that high. An APY below 0 or above 25%, or above 0 while the return since launch is negative, is marked for a second look. A flag is not a verdict on the product.`,
      },
    ],
  };
}

/* ------------------------------------------------------------------------------------------ *
 * Categories
 * ------------------------------------------------------------------------------------------ */

/** What each category label means. */
export const CATEGORY_MEANING: Record<Category, string> = {
  tbill: 'Short-term U.S. government bills, held directly or through a fund.',
  'fixed-income': 'Bonds, CLOs and other fixed-income holdings other than T-bills.',
  'private-credit':
    'Loans to borrowers off-chain, such as asset-backed loans, receivables and credit funds.',
  basis: 'Hedged trades that earn funding rates or price spreads while staying market-neutral.',
  lending: 'Lending to on-chain borrowers who post collateral.',
  strategy:
    'A strategy run on-chain by a curator, where the issuer’s label says how it earns rather than from where.',
  'leveraged-yield': 'Borrowing against a yield-bearing asset to hold more of it (looping).',
  other: 'No source names one kind of yield for the product, or it mixes several.',
};

export interface CategoryRule {
  provider: Provider;
  /** How the provider's products get a category, in a sentence or two. */
  how: string;
  /** The wording the source uses and the category it maps to, with examples. */
  mappings: string[];
  sources: Link[];
}

const cat = (c: Category) => CATEGORY_LABEL[c] ?? c;
const productName = (slug: string) => PRODUCTS.find((p) => p.slug === slug)?.name ?? slug;

/** Registry products of one provider, grouped by the issuer's wording and our category. */
function registryMappings(prefix: string, listedOnly: boolean): string[] {
  const groups = new Map<string, string[]>();
  for (const [slug, c] of Object.entries(PRODUCT_CATEGORY)) {
    if (!slug.startsWith(prefix) || (listedOnly && !c.listed)) continue;
    const key = `${c.stated ?? 'No wording'} → ${cat(c.category)}`;
    groups.set(key, [...(groups.get(key) ?? []), productName(slug)]);
  }
  return [...groups.entries()].map(([k, names]) => `${k}: ${names.join(', ')}`);
}

const tableMappings = (t: Record<string, { category: Category; stated: string | null }>) =>
  Object.values(t).map((c) => `${c.stated ?? 'No wording'} → ${cat(c.category)}`);

/** Category, the basis for it and its source of every on-chain savings token of one provider. */
function onchainRule(provider: Provider, how: string): CategoryRule {
  const products = ONCHAIN_PRODUCTS.filter((p) => p.provider === provider);
  const byBasis = Map.groupBy(products, (p) => `${cat(p.category.value)}|${p.category.basis}`);
  const urls = new Set(
    products.flatMap((p) => /https?:\/\/[^\s;,)]+/.exec(p.category.source)?.[0] ?? []),
  );
  return {
    provider,
    how,
    mappings: [...byBasis.values()].map(
      (ps) =>
        `${ps.map((p) => p.name).join(', ')} → ${cat(ps[0]!.category.value)}. ${ps[0]!.category.basis}`,
    ),
    sources: [...urls].map((href) => ({
      href,
      label: `${new URL(href).hostname}, ${checked(ONCHAIN_VAULTS_CHECKED_AT)}`,
    })),
  };
}

/** One entry per provider. A new provider appends one. */
export const CATEGORY_RULES: CategoryRule[] = [
  {
    provider: 'midas',
    how: 'The category Midas gives the product in its marketplace. Fixed Income is shown as T-bills for mTBILL and as fixed income otherwise. Products the marketplace does not list are white-label or retired, and are not shown.',
    mappings: registryMappings('midas-', true),
    sources: [
      {
        href: MIDAS_CATEGORY_SOURCE.page,
        label: `Midas marketplace, ${checked(MIDAS_CATEGORY_SOURCE.checkedAt)}`,
      },
    ],
  },
  {
    provider: 'accountable',
    how: 'Accountable’s API gives each loan a label (credit or yield) and an implementation, not a strategy. A looping loan is leveraged yield, a yield loan is DeFi strategy, anything else is private credit. Where a loan’s own name or badge says more, that wins:',
    mappings: Object.entries(PRODUCT_CATEGORY)
      .filter(([s]) => s.startsWith('accountable-'))
      .map(([s, c]) => `${productName(s)} → ${cat(c.category)}: ${c.note}`),
    sources: [
      {
        href: ACCOUNTABLE_CATEGORY_SOURCE.url,
        label: `Accountable, ${checked(ACCOUNTABLE_CATEGORY_SOURCE.checkedAt)}`,
      },
    ],
  },
  {
    provider: 'morpho',
    how: 'Every Morpho vault is lending: Morpho vaults supply to over-collateralised Morpho lending markets.',
    mappings: [`All vaults → ${cat('lending')}`],
    sources: [],
  },
  {
    provider: 'avant',
    how: 'Avant’s docs describe the protocol’s yield as coming from market-neutral strategies.',
    mappings: registryMappings('avant-', false),
    sources: [{ href: AVANT_CATEGORY_SOURCE, label: 'Avant docs' }],
  },
  {
    provider: 'atoma',
    how: 'Atoma’s docs describe both vaults as hedged, market-neutral trading on perpetual venues.',
    mappings: registryMappings('atoma-', false),
    sources: [
      {
        href: ATOMA_CATEGORY_SOURCE.index,
        label: `Atoma docs, Atoma Index, ${checked(ATOMA_CATEGORY_SOURCE.checkedAt)}`,
      },
      {
        href: ATOMA_CATEGORY_SOURCE.rwa,
        label: `Atoma docs, Atoma RWA, ${checked(ATOMA_CATEGORY_SOURCE.checkedAt)}`,
      },
    ],
  },
  {
    provider: 'lagoon',
    how: 'The strategy category the vault’s curator set in Lagoon, as Lagoon’s app showed it on 2026-12-18, kept in our registry by vault address. A vault with none, or one not listed here, is Other. A vault found later in Lagoon’s factory logs is listed once it is added to the registry.',
    mappings: tableMappings(LAGOON_STRATEGY_CATEGORY),
    sources: [{ href: LAGOON_CATEGORY_SOURCE, label: 'Lagoon app API, strategyCategory' }],
  },
  {
    provider: 'euler',
    how: 'Every Euler vault we list lends its deposits against collateral; Euler’s own labels describe its products as lending and borrowing markets. Vaults that only hold collateral are not listed.',
    mappings: [`${EULER_CATEGORY.stated} → ${cat(EULER_CATEGORY.category)}`],
    sources: [{ href: EULER_CATEGORY_SOURCE, label: 'Euler labels API' }],
  },
  {
    provider: 'kamino',
    how: 'Kamino Earn vaults lend one deposit token into Kamino Lend reserves.',
    mappings: [`${KAMINO_CATEGORY.stated} → ${cat(KAMINO_CATEGORY.category)}`],
    sources: [{ href: KAMINO_CATEGORY_SOURCE, label: 'Kamino vaults API' }],
  },
  {
    provider: 'upshift',
    how: 'The type label Upshift gives the vault. DeFi Yield says the yield is earned on-chain by a strategy, not where it comes from, so it is DeFi strategy. A vault with no label, or another label (Pre-deposit is a stage, not a source of yield), is Other. Descriptions are not read for a finer category.',
    mappings: tableMappings(UPSHIFT_PUBLIC_TYPE_CATEGORY),
    sources: [{ href: UPSHIFT_CATEGORY_SOURCE, label: 'Upshift API, public_type' }],
  },
  {
    provider: 'nest',
    how: 'Nest’s API carries no strategy label. The category comes from the asset class Nest’s docs name for the vault, from the asset the vault targets in Nest’s API, or from the vault’s own name. A vault none of these name is Other.',
    mappings: [
      ...new Set(
        Object.values(NEST_VAULT_CATEGORY).map(
          (c) => `${c.stated ?? 'No wording'} → ${cat(c.category)}. Source: ${c.note}`,
        ),
      ),
    ],
    sources: [
      { href: NEST_CATEGORY_SOURCE, label: 'Nest docs, asset classes' },
      {
        href: NEST_API_CATEGORY_SOURCE.url,
        label: `Nest API, ${checked(NEST_API_CATEGORY_SOURCE.checkedAt)}`,
      },
    ],
  },
  {
    provider: 'concrete',
    how: `The vault contract states no strategy, so every Concrete vault is Other: the curator connects the strategies and Concrete’s app describes them, which we do not read. The vault list is fixed in our code, made on ${CONCRETE_CHECKED_AT} from the Earn V2 factory contracts: vaults above $100,000. ${CONCRETE_NOT_READ.v2Note} ${CONCRETE_NOT_READ.v1Note}`,
    mappings: ['No strategy stated by the contract → Other'],
    sources: [{ href: CONCRETE_DOCS, label: 'docs.concrete.xyz, checked 16 Dec 2026' }],
  },
  {
    provider: 'ember',
    how: 'The strategy line Ember’s API gives the vault. Where the vault’s description in the same API is more specific (“runs looping strategies”), the description decides. A line that names no source of yield we have a category for is Other.',
    mappings: [
      ...Object.entries(EMBER_STRATEGY_CATEGORY).map(([k, c]) => `${k} → ${cat(c)}`),
      ...Object.entries(EMBER_VAULT_CATEGORY).map(
        ([k, c]) => `${k}, ${c.described} → ${cat(c.category)}`,
      ),
    ],
    sources: [{ href: EMBER_CATEGORY_SOURCE, label: 'Ember API, strategy and description' }],
  },
  {
    provider: 'pareto',
    how: 'Every Pareto vault lends to one named borrower, so each is Private credit. The borrower’s vertical as Pareto’s live-vaults page states it is kept beside the category. The vault list follows the addresses Pareto publishes; no contract lists them.',
    mappings: ['One borrower per vault, lent to in epochs → Private credit'],
    sources: [
      {
        href: PARETO_CATEGORY_SOURCE,
        label: 'docs.pareto.credit, live vaults, checked 16 Dec 2026',
      },
    ],
  },
  {
    provider: 'blockhouse',
    how: `The Bedrock vault lends to one credit facility through a Pareto vault, and the Senior and Junior tranches hold its shares, so all three are ${cat(BLOCKHOUSE_CATEGORY.category)}. The vault list is the contracts on Blockhouse’s vault page; the tranches hold only Bedrock shares, so totals count the Bedrock vault and leave the tranches out.`,
    mappings: [`${BLOCKHOUSE_CATEGORY.stated} → ${cat(BLOCKHOUSE_CATEGORY.category)}`],
    sources: [
      {
        href: BLOCKHOUSE_CATEGORY_SOURCE,
        label: 'Blockhouse strategies page, checked 18 Dec 2026',
      },
    ],
  },
  {
    provider: 'wildcat',
    how: `Every Wildcat market is ${cat(WILDCAT_CATEGORY.category)}: Wildcat’s docs describe the protocol as undercollateralised, fixed-rate credit markets.`,
    mappings: [`${WILDCAT_CATEGORY.stated} → ${cat(WILDCAT_CATEGORY.category)}`],
    sources: [{ href: WILDCAT_CATEGORY_SOURCE, label: 'Wildcat docs, introduction' }],
  },
  onchainRule(
    'sky',
    'Sky’s docs describe a savings rate set by governance, not a strategy, so sUSDS is Other.',
  ),
  onchainRule('ethena', 'The source of yield Ethena’s docs name for staked USDe.'),
  onchainRule('spark', 'What Spark’s docs and address registry say each vault does.'),
  onchainRule('maple', 'The source of yield Maple’s docs name for the syrup pools.'),
  onchainRule('fluid', 'fTokens are the deposit side of Fluid’s lending protocol.'),
  onchainRule('circle', 'What Circle’s docs say the fund behind USYC invests in.'),
  onchainRule('centrifuge', 'What Centrifuge and the fund’s manager say each fund holds.'),
  onchainRule(
    'curvance',
    'Curvance’s isolated lending markets are not products: they are shown as lending market supply and never added to product totals or categories. Only its Earn vault is a product, and it supplies to those markets.',
  ),
  {
    provider: 'tydro',
    how: 'Tydro is a lending market, not a product: its reserves are shown as lending market supply and never added to product totals or categories.',
    mappings: [],
    sources: [],
  },
];

function categoriesSection(): Section {
  const order = Object.keys(CATEGORY_MEANING) as Category[];
  return {
    id: 'categories',
    title: 'Categories',
    lead: 'A category says where a product’s yield comes from, in the issuer’s own words where it gives them. It is a label, not a rating. We map each provider’s wording to one of these categories:',
    entries: [
      {
        title: 'The categories',
        body: '',
        list: order.map((c) => `${cat(c)}: ${CATEGORY_MEANING[c]}`),
        links: order.map((c) => ({ href: `/vaults?category=${c}`, label: `${cat(c)} products` })),
      },
      ...CATEGORY_RULES.map((r) => ({
        collapsed: true,
        title: providerName(r.provider),
        body: r.how,
        list: r.mappings,
        links: [
          { href: `/providers/${r.provider}`, label: `${providerName(r.provider)} provider page` },
          ...r.sources,
        ],
      })),
    ],
  };
}

/* ------------------------------------------------------------------------------------------ *
 * Sources
 * ------------------------------------------------------------------------------------------ */

/** Sources that serve several providers. */
const SHARED_SOURCES: Entry[] = [
  {
    title: 'Our own indexer',
    body: 'Reads finalized blocks on every chain we cover: token supply, NAV feeds, share prices, contract settings and events. It trails the chain head by minutes.',
  },
  {
    title: 'Merkl',
    body: 'Live reward campaigns on vaults and tokens, read every hour. Rewards are shown apart from the base yield and added only to the total.',
  },
  {
    title: 'Pendle contracts',
    body: 'Fixed rates of principal tokens (PT) on Ethereum, Arbitrum and Monad, read on-chain at one block per chain: the rate implied by each market’s last trade, e^ln − 1 over a 365-day year, earned only by holding the PT to expiry. It is a quote, not a realised return, so it enters no ranking, median or total. Active markets with $100K or more of pool liquidity are listed.',
    links: [{ href: '/fixed-rates', label: 'Fixed rates' }],
  },
  {
    title: 'U.S. Treasury',
    body: 'The daily 13-week T-bill rate, the benchmark every USD yield is compared with.',
  },
  {
    title: 'Sourcify',
    body: 'Whether a contract’s source code is public and matches what is deployed.',
  },
];

function sourcesSection(): Section {
  const providers = [
    ...PROVIDER_ORDER,
    ...(Object.keys(PROVIDERS) as Provider[]).filter((p) => !PROVIDER_ORDER.includes(p)),
  ];
  return {
    id: 'sources',
    title: 'Where the numbers come from',
    lead: 'Each provider’s numbers come from its contracts, its public API, or both. A product page’s Verify the data section links the contracts and reads behind its figures.',
    entries: [
      ...SHARED_SOURCES,
      ...providers.map((p) => ({
        collapsed: true,
        title: PROVIDERS[p].name,
        body: '',
        list: PROVIDERS[p].dataSources,
        links: [{ href: `/providers/${p}`, label: `${PROVIDERS[p].name} provider page` }],
      })),
    ],
  };
}

/* ------------------------------------------------------------------------------------------ *
 * Incidents, detected events and changes
 * ------------------------------------------------------------------------------------------ */

export const EVENTS_SUMMARY = `Incidents are documented by hand from public sources; no automatic rule ever creates one. Rules record detected events, which nobody has verified: a NAV fall of ${NAV_DROP_INCIDENT_PCT}% or more in one update, a daily share-price fall of more than ${ratioPct(SHARE_PRICE_DROP_MIN)} (${NAV_DROP_INCIDENT_PCT}% for funds marked to market), an APY drop held for ${APY_DROP_CONFIRM_SNAPSHOTS} hourly snapshots, a pause seen between two snapshots. Everything else that changes (fees, caps, limits, curators, owners) is recorded as a change.`;

function eventsSection(): Section {
  const tracked = Object.entries(PROVIDER_EVENT_COVERAGE).map(
    ([p, c]) =>
      `${p === 'contracts' ? 'Contracts of every product' : providerName(p)}: ${listText(c.tracks)}.`,
  );
  return {
    id: 'events',
    title: 'Incidents, detected events and changes',
    lead: 'Every product has a log of what happened to it. Each entry has a date, a source and a transaction link where there is one, and belongs to one of three kinds.',
    entries: [
      {
        title: 'Three kinds of entry',
        body: '',
        list: [
          'Incident: documented by hand from a public source we fetched. Only confirmed events are listed; claims a party makes about itself are labelled as stated by that party, and estimates as estimates.',
          'Detected: found by one of the rules below and not verified by anyone. Shown as “Detected, unverified”.',
          'Change: a fact that changed, such as a fee, a cap, a limit, a curator or an owner.',
        ],
        links: [
          { href: '/incidents', label: 'Documented incidents' },
          { href: '/changes', label: 'Changes and detected events' },
        ],
      },
      {
        title: 'NAV fall (Midas)',
        body: `Every NAV feed update below the one before it is recorded. A fall of ${NAV_DROP_INCIDENT_PCT}% or more in one update is detected; a smaller one is a change. The first ${NAV_SETUP_ROUNDS} rounds of a feed replace set-up values and are never recorded. Updates of one feed less than ${hours(NAV_DEDUPE_WINDOW_MS)} apart are shown as one movement, the largest fall of the run.`,
      },
      {
        title: 'Share price fall',
        body: `A daily share price more than ${ratioPct(SHARE_PRICE_DROP_MIN)} below the day before is detected. This is how bad debt or a realised loss shows in a vault. It applies to Morpho and Concrete vaults and to the savings tokens whose contracts state a price (Sky, Ethena, Spark, Maple, Fluid), over 90 days of daily history, recorded once per product and day, and to Kamino vaults between two snapshots. Nest, Ember and Upshift vaults, Circle USYC and the Centrifuge funds hold assets marked to market, so their price also falls on ordinary days: for them a daily fall must be more than ${NAV_DROP_INCIDENT_PCT}%. Pareto vaults use that same threshold. A Pareto vault’s price is set when an epoch settles, so a fall shows at that step; Blockhouse’s Bedrock vault and its Senior and Junior tranches follow the same rule. The borrower default flag and fee changes are recorded as their own events; the vault being paused while an epoch runs is not an event.`,
      },
      {
        title: 'APY drop (Accountable)',
        body: `A drop is detected when ${APY_DROP_CONFIRM_SNAPSHOTS} hourly snapshots in a row each sit at least ${APY_DROP_MIN_PP} percentage points and at least ${ratioPct(APY_DROP_MIN_RELATIVE)} below the snapshot just before the run. One or two low readings are treated as noise and not stored. The event is dated to the first low snapshot and recorded once per drop.`,
      },
      {
        title: 'Pauses',
        body: 'A pause seen by comparing two snapshots (an Accountable, Lagoon or Atoma vault, a Tydro reserve, deposits or withdrawals paused in an Upshift or Ember vault contract) is detected. A pause in a Midas contract’s on-chain logs is a change, because Midas pauses single functions as routine operations. Unpausing, and a Tydro reserve being frozen or unfrozen, are changes.',
      },
      {
        title: 'Markets added and removed (Morpho)',
        body: `A market counts as part of a vault once it holds ${ratioPct(MORPHO_MARKET_MIN_SHARE)} of the vault’s assets, and as removed only once it falls under ${ratioPct(MORPHO_MARKET_EXIT_SHARE)} or disappears, so a market hovering at the edge is not added and removed over and over.`,
      },
      {
        title: 'What is watched, per provider',
        body: 'Fields not listed here are not tracked.',
        list: tracked,
      },
      {
        title: 'How changes are found',
        body: '',
        list: EVENT_SOURCES.map((s) => `${EVENT_COVERAGE[s].label}: ${EVENT_COVERAGE[s].method}`),
      },
      {
        title: 'What keeps false events out',
        body: '',
        list: [
          'Only products present in two consecutive snapshots are compared, so a failed fetch never reads as a product disappearing.',
          'A field that could not be read is skipped, never read as zero.',
          `The first ${days(TRACKING_HOLDBACK_MS)} after we start tracking a source are a baseline: events seen between snapshots in that time are not shown.`,
          'A control field seen for the first time is not a change, because there is no earlier value to compare with.',
        ],
      },
      {
        title: 'Coverage',
        body: 'On-chain events are complete from each contract’s deployment block. Events found by comparing snapshots exist only from the first snapshot we stored and are dated to within the snapshot interval. A product with no events has none that match these rules in the covered period.',
      },
      ...incidentCoverageEntries(),
    ],
  };
}

/* ------------------------------------------------------------------------------------------ *
 * Contract facts
 * ------------------------------------------------------------------------------------------ */

const FACTS: Entry[] = [
  {
    title: 'Contract facts',
    body: 'Things we read from the chain or from Sourcify about a contract: the standards it answers (ERC-20, ERC-4626, ERC-7540, ERC-165), whether it is a proxy and who can upgrade it, who holds each role (owner, curator, guardian), whether it is paused, and whether its source is public on Sourcify. Each is read at a block, shown with that block number, and linked to the contract on the explorer.',
  },
  {
    title: 'What an address is',
    body: 'An address that holds power is described by what it is on-chain: a Safe multisig with its threshold and owner count (for example 4 of 7), a timelock with its minimum delay, a contract with its own owner, or a single key (an address with no code). This describes the setup; it does not judge whether it is adequate.',
  },
  {
    title: 'Could not read',
    body: '“Could not read” means the call or request failed, so we do not know. It is different from a value that is absent, which is shown as “No paused() function” or “Not a proxy”. We never hide a failed read.',
  },
  {
    title: 'Oracles and feeds',
    body: 'For each Morpho market we read the oracle contract and classify it from its settings: price feeds (one or more feed contracts), vault exchange rate (a vault and no feed), fixed price (neither), or unknown type. For a feed we show its description, latest answer and the time of its last update. Heartbeats are not stored on-chain, so we do not say whether an update is late.',
  },
  {
    title: 'NAV values out of line',
    body: `A Midas NAV feed answer more than ${NAV_OUTLIER_FACTOR} times above or below the level the feed mostly reports (typically a value posted without its scaling) is left out of the price chart and counted in its caption.`,
  },
  {
    title: 'Redemptions, deposits and NAV cadence',
    body: `Counts, durations and sums derived from the on-chain logs we store: how long Midas redemptions take, deposit detail and how often a NAV feed updates. Each is shown for the last ${DERIVED_WINDOW_DAYS} days next to all time.`,
  },
];

function factsSection(): Section {
  return {
    id: 'facts',
    title: 'Contract facts',
    lead: 'What we read about the contracts behind each product, and how we say what we could not read.',
    entries: [...FACTS, ...riskNoteEntries()],
  };
}

/** Every prose section, in page order. */
export function methodologySections(): Section[] {
  return [
    { id: 'principles', title: 'In short', lead: INTRO, entries: PRINCIPLES },
    apySection(),
    yieldSection(),
    returnsSection(),
    marketsSection(),
    leveragedSection(),
    equitiesSection(),
    categoriesSection(),
    sourcesSection(),
    eventsSection(),
    factsSection(),
  ];
}

/** The sections as plain text (markdown), for llms-full.txt. Site links become absolute. */
export function methodologyText(siteUrl: string): string {
  const abs = (href: string) => (href.startsWith('/') ? `${siteUrl}${href}` : href);
  return methodologySections()
    .map((s) => {
      const entries = s.entries.map((e) => {
        const lines = [`### ${e.title}`, ''];
        if (e.body) lines.push(e.body, '');
        if (e.list?.length) lines.push(...e.list.map((l) => `- ${l}`), '');
        if (e.links?.length)
          lines.push(`See: ${e.links.map((l) => `[${l.label}](${abs(l.href)})`).join(', ')}`, '');
        return lines.join('\n').trimEnd();
      });
      return [`## ${s.title}`, '', s.lead, '', entries.join('\n\n')].join('\n');
    })
    .join('\n\n');
}
