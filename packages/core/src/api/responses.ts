import { z } from 'zod';
import {
  adminFactsSchema,
  feedFactsSchema,
  morphoOracleFactsSchema,
  tokenFactsSchema,
  vaultFactsSchema,
} from '../contract-facts';
import {
  APY_SOURCES,
  CATEGORY_IDS,
  DATA_SOURCES,
  DENOMINATIONS,
  EVENT_SOURCE_IDS,
  PROVIDER_IDS,
  ListMeta,
  Meta,
  SOURCE_KEYS_ENUM,
  chainId,
  d,
  envelope,
  fraction,
  iso,
  isoDay,
  metaWith,
  nullableOf,
} from './common';
import { HISTORY_METRICS, MARKET_PROTOCOLS } from './query';

/* -------------------------------------------------------------------------------------------
 * Small pieces
 * ----------------------------------------------------------------------------------------- */

const str = (description: string, example?: unknown) => d(z.string(), description, example);
const nstr = (description: string, example?: unknown) =>
  nullableOf(z.string(), description, example);
const rate = (description: string) =>
  nullableOf(fraction, `${description} Fraction: 0.0642 is 6.42%. Null when unknown.`);
const usd = (description: string) =>
  nullableOf(z.number(), `${description} In USD. Null when unknown.`);
const day = (description: string) => d(isoDay, `${description} UTC day, YYYY-MM-DD.`);
const at = (description: string) => d(iso, `${description} ISO 8601 UTC.`);
const nat = (description: string) =>
  nullableOf(iso, `${description} ISO 8601 UTC. Null when unknown.`);
const int = (description: string) => d(z.number().int(), description);

export const SourceTagSchema = z
  .object({
    field: str('Field or field group the figure sits in, for example tvlUsd or access.'),
    source: d(
      SOURCE_KEYS_ENUM,
      'Where the figure comes from. on-chain is our own read of a public chain; the others are third parties.',
    ),
  })
  .meta({ id: 'SourceTag' });

/** Fields every row of a gateable list carries. */
const licenceFields = {
  withheld: d(
    z.array(z.string()),
    'Field paths that are null because their source does not allow redistribution yet (see meta.attribution and the licensing section of the docs). A field that is null and not listed here is unknown.',
  ),
  sources: d(
    z.array(SourceTagSchema),
    'For each figure that is present, its source. One entry per field and source.',
  ),
};

/* -------------------------------------------------------------------------------------------
 * Vaults
 * ----------------------------------------------------------------------------------------- */

export const Incentive = z
  .object({
    name: str('Name of the reward or programme.'),
    form: d(z.enum(['points', 'token', 'unknown']), 'What is paid: points, a token or unknown.'),
    rate: rate('Reward rate, APY-equivalent for unit apy and simple interest for unit apr.'),
    unit: d(
      z.enum(['apy', 'apr']),
      'apr is simple interest (Merkl rewards, not compounded); apy is APY-equivalent.',
    ),
    inTotal: d(z.boolean(), 'True when totalApy already contains this incentive.'),
    note: nstr('Caveat from the source about this incentive.'),
    amount: nstr(
      'Shown by the source instead of a rate when it has none, for example "357 a day".',
    ),
    sourceUrl: nstr('Where the number comes from, for example the Merkl opportunity page.'),
  })
  .meta({ id: 'Incentive' });

export const ApySpan = z
  .object({
    from: at('First observation.'),
    to: at('Last observation.'),
    days: d(z.number(), 'Days between the two observations; can differ from the nominal window.'),
    cumulative: d(z.number(), 'Return between the two observations, a fraction.'),
  })
  .meta({ id: 'ApySpan' });

export const VaultRow = z
  .object({
    slug: str(
      'Stable id of the vault, for example midas-mfone. Use it in /vaults/{slug}.',
      'midas-mfone',
    ),
    name: str('Product name.'),
    provider: d(z.enum(PROVIDER_IDS), 'Provider that issues or runs the product.'),
    curator: nstr('Curator or manager. Midas is its own issuer.'),
    category: d(
      z.enum(CATEGORY_IDS),
      'What the yield comes from, as the issuer describes it. A label, not a rating.',
    ),
    chains: d(z.array(chainId), 'Chain ids the product is deployed on.'),
    denomination: d(z.enum(DENOMINATIONS), 'Unit the product is quoted in.'),
    url: str('Page on BearingInsider.'),
    tvlUsd: usd('Total value locked.'),
    tvlGap: nullableOf(
      z.enum(['backfill', 'no-nav', 'no-price']),
      'Why tvlUsd is null: backfill (history still being indexed, it will appear), no-nav (no NAV feed or update on record) or no-price (no USD price for the quote unit). Null when tvlUsd is known.',
    ),
    netApy: rate(
      'Net APY. Midas: annualised 30-day NAV change. Accountable: 30-day share-price change after fees, as reported by its API under seven days of our readings. Morpho: realized 30-day APY after fees, without rewards. Other providers: see apySource.',
    ),
    apySource: nullableOf(
      z.enum(APY_SOURCES),
      'Where netApy comes from. Null when there is no APY.',
    ),
    capacityUsed: nullableOf(
      fraction,
      'Share of the capacity in use, 0 to 1. Null when the product has no stated capacity.',
    ),
    netFlows30dUsd: usd(
      'Net flows over the last 30 days: mints minus burns or deposits minus withdrawals.',
    ),
    dataSource: d(z.enum(DATA_SOURCES), 'Where the headline numbers come from.'),
    backfillProgress: d(
      z.number(),
      'Share of the history the indexer has read, 0 to 1. 1 for products read from an API.',
    ),
    incentivesTracked: nullableOf(
      z.boolean(),
      'False: the total is not measured, only the base is known. Null when the product has no APY.',
    ),
    baseApy: rate('Yield without incentives.'),
    incentivesRate: rate(
      'Sum of the incentives that are inside totalApy. Null when incentives are not tracked.',
    ),
    totalApy: rate(
      'Base plus the incentives counted in the total. Null when incentives are not tracked.',
    ),
    incentives: d(z.array(Incentive), 'Incentives behind the yield, counted or not.'),
    curators: d(
      z.array(z.string()),
      'Every curator or manager credited for the product, first one is curator. Empty when none.',
    ),
    asOf: nat(
      'Time of the read behind tvlUsd and netApy: the provider snapshot, or for on-chain products the oldest indexer head of its chains.',
    ),
    apyWindows: nullableOf(
      z.object({
        d1: rate('Trailing 1-day APY from the same series as netApy.'),
        d7: rate('Trailing 7-day APY from the same series as netApy.'),
        d30: rate('Trailing 30-day APY from the same series as netApy.'),
        observed: nullableOf(
          z.object({
            d7: nullableOf(ApySpan, '7-day window.'),
            d30: nullableOf(ApySpan, '30-day window.'),
          }),
          'The two observations behind d7 and d30 when we computed them from the product\u2019s own price series. Null when the windows come from a provider API.',
        ),
      }),
      'APY over trailing windows, from the share price or NAV behind netApy. Null when the source gives one rate only (Euler, Accountable, Upshift) or the figure is withheld.',
    ),
    tvlHeldInListedUsd: usd(
      'Part of tvlUsd that is shares of other products in this list (a fund of funds holding a listed vault). Totals leave it out so the same dollars are not counted twice. Null when none.',
    ),
    belowHigh: nullableOf(
      z.object({
        pct: d(
          fraction,
          'How far the latest price is below its 90-day high, as a fraction of the high.',
        ),
        highAt: day('Day of the 90-day high.'),
      }),
      'Set when netApy is a trailing price change and the latest price is more than 1% below its 90-day high. A fact, not a verdict. Null otherwise or when withheld.',
    ),
    apyOutlier: nullableOf(
      z.boolean(),
      'True when netApy is below 0 or above 25%, or positive while the return since launch is negative. Shown, but worth a second look. Null when netApy is null.',
    ),
    ...licenceFields,
  })
  .meta({ id: 'VaultRow' });

export const ConfigValue = z
  .object({
    value: d(z.number(), 'Value in the unit the field names.'),
    setAt: at('Time of the config event.'),
    txHash: str('Transaction that set it.'),
  })
  .meta({ id: 'ConfigValue' });

export const VaultAccess = z
  .object({
    providerUrl: str('Issuer or platform site, where deposits and redemptions happen.'),
    note: str('Where to act on this.'),
    source: nstr(
      'Where the access facts come from. Null when the provider publishes none we read.',
    ),
    asOf: nat('Time of the source read.'),
    deposits: nullableOf(
      z.enum(['open', 'closed', 'paused']),
      'Deposit status as the source reports it. Accountable only.',
    ),
    depositAsset: nstr('Asset deposits are made in. Accountable only.'),
    permissionLevel: nullableOf(
      z.number().int(),
      'Permission level the source reports. Accountable only.',
    ),
    verificationLevel: nstr('Verification level the source reports. Accountable only.'),
    maturesAt: nat('Maturity of the loan. Accountable only.'),
    depositClosesAt: nat('When deposits close. Accountable only.'),
    performanceFee: rate('Performance fee. Accountable only.'),
    minDepositTokens: nullableOf(ConfigValue, 'Minimum deposit, in tokens. Midas only.'),
    instantRedemptionFee: nullableOf(
      ConfigValue,
      'Instant redemption fee, a fraction. Midas only.',
    ),
    instantRedemptionDailyLimitTokens: nullableOf(
      ConfigValue,
      'Daily limit of instant redemptions, in tokens. Midas only.',
    ),
  })
  .meta({ id: 'VaultAccess' });

const MorphoAllocation = z.object({
  marketId: str('Morpho market id, or "unallocated" for idle assets.'),
  loanSymbol: nstr('Loan token of the market.'),
  collateralSymbol: nstr('Collateral token. Null for an idle market.'),
  supplyAssets: d(z.number(), 'Supplied by the vault, in asset units.'),
  share: d(z.number(), 'Share of the vault total assets, 0 to 1.'),
  supplyCap: nullableOf(z.number(), 'Supply cap in asset units. Null: no cap or unknown.'),
});

export const MorphoVaultFacts = z
  .object({
    version: d(z.enum(['v1', 'v2']), 'MetaMorpho V1 or Morpho Vault V2.'),
    address: str('Vault contract, lowercase.'),
    chainId,
    asset: d(
      z.object({ symbol: z.string(), address: z.string(), decimals: z.number().int() }),
      'Underlying asset.',
    ),
    performanceFee: rate('Performance fee.'),
    managementFee: rate('Management fee (V2 only).'),
    timelockSeconds: nullableOf(z.number(), 'Timelock, in seconds.'),
    withdrawableAssets: nullableOf(z.number(), 'Assets that can be withdrawn now, in asset units.'),
    apy: d(
      z.object({
        d1: rate('Realized APY over 1 day, after fees, without rewards.'),
        d7: rate('Realized APY over 7 days, after fees, without rewards.'),
        d30: rate('Realized APY over 30 days, after fees, without rewards.'),
        d90: rate('Realized APY over 90 days, after fees, without rewards.'),
      }),
      'Realized APY windows from the share price.',
    ),
    allocations: z.array(MorphoAllocation),
  })
  .meta({ id: 'MorphoVaultFacts' });

const NestWindows = z.object({
  d7: rate('7-day window.'),
  d30: rate('30-day window.'),
  sec30d: rate('30-day SEC-style yield as Nest states it.'),
});

export const NestVaultFacts = z
  .object({
    address: str(
      'Vault (share token) contract on Plume, lowercase. Found on chain from the logs of the deployer Nest uses.',
    ),
    accountant: nstr('Accountant contract that sets the share rate, found on chain.'),
    teller: nstr('Teller contract for deposits and withdrawals, found on chain.'),
    chains: d(
      z.array(chainId),
      'Chains the share token is on. 501 is Solana. For a vault outside Nest’s list: the chains we read where the token has a contract.',
    ),
    apiListed: d(
      z.boolean(),
      'Whether Nest’s public vault list includes the vault. False for vaults listed from the chain alone: their API-only fields are empty.',
    ),
    partner: nstr(
      'A firm the vault’s token name names (as the name spells it). Not a curator: neither Nest nor the contract states a role.',
    ),
    depositAssets: d(z.array(z.string()), 'Assets Nest accepts for deposits.'),
    holders: nullableOf(z.number().int(), 'Holders as Nest reports them.'),
    targetApy: rate('Target APY as Nest states it. A target, not a measurement.'),
    navApy: d(NestWindows, 'APY from the NAV (share rate) as Nest computes it.'),
    compositionApy: d(NestWindows, 'APY of the holdings as Nest computes it.'),
    composition: d(
      z.array(z.object({ slug: z.string(), name: z.string() })),
      'Holdings Nest names, by its own ids.',
    ),
    heldInNest: d(
      z.array(z.object({ slug: z.string(), usd: z.number() })),
      'Shares of other listed Nest vaults this vault holds, in USD (see heldSource).',
    ),
    heldSource: d(
      z.enum(['on-chain', 'nest-api']),
      'Where heldInNest comes from: on-chain (balances on Plume, Ethereum and Monad × the held vault’s rate × USD price) or nest-api.',
    ),
    liquiditySchedule: d(
      z.array(
        z.object({
          date: day('Date of the commitment.'),
          businessDays: nullableOf(z.number(), 'Business days from the read, as Nest states it.'),
          usd: d(z.number(), 'Cumulative USD of redemptions Plume commits to fulfil by this date.'),
        }),
      ),
      'Redemption commitments as Nest publishes them, nearest first. Empty when Nest states none.',
    ),
    tvlSource: d(
      z.enum(['on-chain', 'nest-api']),
      'Where the row’s tvlUsd comes from: on-chain (share count across chains posted on Plume × rate × USDC price) or nest-api (no fresh count posted).',
    ),
    onchain: nullableOf(
      z.object({
        block: int('Plume block of the read.'),
        readAt: at('Time of the block.'),
        family: d(
          z.enum(['boring', 'hub']),
          'Contract family: boring (Veda BoringVault and accountant) or hub (NestShareOFT and NestHubAccountant).',
        ),
        shareName: nstr('Share token name.'),
        shareSymbol: nstr('Share token symbol.'),
        decimals: int('Share token decimals.'),
        plumeSupply: d(
          z.number(),
          'Shares on Plume (totalSupply). Bridged shares are burned on Plume and minted on the other chain, so this leaves them out.',
        ),
        globalShares: nullableOf(
          z.number(),
          'Share count across all chains, as Nest’s updater posts it on a NestHubAccountant with each rate update (for boring vaults a second accountant). Null when none was found.',
        ),
        sharesPostedBy: nstr('Accountant that posted globalShares, lowercase.'),
        sharesPostedAt: nullableOf(iso, 'Time globalShares was posted.'),
        supply: d(
          z.record(z.string(), z.number()),
          'Shares by chain id where we read totalSupply (Plume, Ethereum, Monad). Shares on other chains are not read.',
        ),
        rate: d(z.number(), 'Share price in the base asset, as the accountant sets it.'),
        base: d(
          z.object({
            address: str('Base asset on Plume, lowercase.'),
            symbol: nstr('Base asset symbol.'),
            decimals: int('Base asset decimals.'),
          }),
          'Asset the rate is stated in.',
        ),
        baseUsd: nullableOf(
          z.object({
            price: d(z.number(), 'USD per base unit.'),
            at: at('Time of the price.'),
            source: str('Price source.'),
          }),
          'USD price of the base asset used for TVL.',
        ),
        lastRateUpdate: nullableOf(iso, 'Time of the accountant’s last rate update.'),
        accountantPaused: nullableOf(z.boolean(), 'Accountant pause flag.'),
        tellerPaused: nullableOf(
          z.boolean(),
          'Boring vaults only: teller pause flag (deposits and bridging).',
        ),
        managementFee: rate('Annual management fee taken from the rate.'),
        performanceFee: rate(
          'Hub vaults only: fee on gains above the high-water mark. Null where the accountant has none.',
        ),
        hurdleRate: rate('Hub vaults only: annual hurdle rate before the performance fee.'),
        historyFrom: nullableOf(
          isoDay,
          'First day of the daily share price read on chain; earlier days are Nest API figures.',
        ),
      }),
      'Reads on Plume by our indexer. Null when the accountant could not be read.',
    ),
    fetchedAt: at('Time of our snapshot (the reads on chain).'),
    apiFetchedAt: nullableOf(
      iso,
      'Time the fields only Nest’s API has were read (chains, depositAssets, holders, targetApy, navApy, compositionApy, composition, liquiditySchedule). Older than fetchedAt when the API did not answer and they were carried.',
    ),
  })
  .meta({ id: 'NestVaultFacts' });

const Contract = z.object({
  id: str('chainId:address, stable.', '1:0x0000000000000000000000000000000000000000'),
  chainId,
  chain: str('Chain name.'),
  role: str('Role of the contract, for example midas.token.'),
  address: str('Contract address, as stored (lowercase for EVM chains).'),
  explorerUrl: nstr('Block explorer page. Null when the chain has none on record.'),
  startBlock: int('Block the indexer starts at.'),
  syncedToBlock: nullableOf(z.number().int(), 'Last block the indexer has read.'),
  backfillProgress: d(z.number(), 'Share of the history read, 0 to 1.'),
});

/** The contract facts of @bearing/core, with the feed time as ISO instead of Unix seconds. */
const apiFeedFacts = feedFactsSchema.extend({
  updatedAt: nullableOf(iso, 'Time of the last feed round. ISO 8601 UTC.'),
});
export const ApiContractFacts = z
  .discriminatedUnion('kind', [
    vaultFactsSchema,
    tokenFactsSchema,
    adminFactsSchema,
    morphoOracleFactsSchema,
    apiFeedFacts,
  ])
  .meta({
    id: 'ContractFacts',
    description:
      'What the chain and Sourcify say about one address at one block. A null field means the read failed or does not apply.',
  });

const FactRow = z.object({
  id: str('chainId:address, stable.', '1:0x0000000000000000000000000000000000000000'),
  chainId,
  address: str('Contract address.'),
  blockNumber: nullableOf(z.number().int(), 'Block the facts were read at.'),
  checkedAt: at('Time of the read.'),
  facts: ApiContractFacts,
});

export const VaultDetail = VaultRow.extend({
  backfillComplete: d(z.boolean(), 'True when every contract of the product is fully indexed.'),
  yieldBasis: nullableOf(
    z.object({
      source: nullableOf(z.enum(APY_SOURCES), 'Where the numbers come from. Null when withheld.'),
      basis: nstr('One sentence on how base, incentives and total relate. Null when withheld.'),
      merkl: nullableOf(
        z.object({
          apr: d(fraction, 'Sum of the reward APR over the live Merkl campaigns. Fraction.'),
          endsAt: nat('Latest end of the live campaigns.'),
          nativeApr: nullableOf(
            fraction,
            'Merkl’s own estimate of the underlying yield. Fraction. Never added to the total.',
          ),
          url: str('Merkl opportunity page of the largest campaign.'),
          fetchedAt: at('Time of the Merkl snapshot.'),
        }),
        'Merkl rewards, when part of this yield.',
      ),
    }),
    'How the yield is put together. Null when there is no APY.',
  ),
  access: VaultAccess,
  price: d(
    z.object({
      label: str('What the price series is, for example NAV per token.'),
      source: nstr('Where the series comes from. Null when withheld.'),
      change30d: rate('Price change over 30 days.'),
      points: nullableOf(z.number().int(), 'Points in the daily series. Null when withheld.'),
    }),
    'The daily price series behind /vaults/{slug}/history.',
  ),
  holders: nullableOf(
    z.object({
      count: int('Holders.'),
      top10Share: d(fraction, 'Share of supply held by the 10 largest holders, 0 to 1.'),
      largestShare: d(fraction, 'Share of supply held by the largest holder, 0 to 1.'),
    }),
    'Holder concentration. Null when the indexer does not read holders for this product.',
  ),
  supplyTokens: nullableOf(z.number(), 'Token supply, in tokens.'),
  liveSince: nat('First mint or inception.'),
  withdrawals: nullableOf(
    z.object({ count: int('Exit events seen.'), last: nat('Time of the last exit event.') }),
    'Exit events seen by the indexer. Accountable and Atoma only.',
  ),
  morpho: nullableOf(MorphoVaultFacts, 'Morpho vaults only.'),
  nest: nullableOf(NestVaultFacts, 'Nest (Plume) vaults only.'),
  contracts: z.array(Contract),
  contractFacts: d(
    z.object({
      note: str('How to read the facts.'),
      contracts: z.array(FactRow),
      admins: z.array(FactRow),
    }),
    'Contract and admin facts read from the chain and Sourcify at a block.',
  ),
}).meta({ id: 'VaultDetail' });

const VaultSource = z.object({
  id: str('Input id.'),
  name: str('Input name.'),
  asOf: nat('Time of this input.'),
  note: nstr('Caveat about this input.'),
});

export const VaultListResponse = envelope(
  z.array(VaultRow),
  metaWith(ListMeta, {
    methodologyVersion: str('Version of the methodology the numbers follow.'),
    sources: d(
      z.array(VaultSource),
      'The inputs behind the figures, each with its own as-of time. Inputs that are withheld are not listed.',
    ),
  }),
).meta({ id: 'VaultListResponse' });

export const VaultResponse = envelope(
  VaultDetail,
  metaWith(Meta, {
    onChainAsOf: nat('Oldest on-chain head time among the chains the vault uses.'),
  }),
).meta({ id: 'VaultResponse' });

/* -------------------------------------------------------------------------------------------
 * History and returns
 * ----------------------------------------------------------------------------------------- */

const SeriesPoint = z.object({
  date: day('Day of the observation.'),
  value: d(z.number(), 'Value in the series unit (meta.unit).'),
});

export const VaultHistoryResponse = envelope(
  z.array(SeriesPoint),
  metaWith(Meta, {
    slug: str('Vault slug.'),
    metric: d(z.enum(HISTORY_METRICS), 'Series returned.'),
    status: d(
      z.enum(['ready', 'backfilling', 'unavailable']),
      'ready, backfilling (history still being indexed) or unavailable (not tracked for this vault).',
    ),
    unit: str('Unit of value.'),
    description: str('What the series is and where it comes from.'),
    note: nstr('Why there are no points, or a limit of the series.'),
    from: day('First day of the window.'),
    to: day('Last day of the window.'),
    count: int('Points returned.'),
  }),
).meta({ id: 'VaultHistoryResponse' });

const Window = z.object({
  cumulativeReturn: nullableOf(fraction, 'Cumulative return over the window. Fraction.'),
  from: day('First day.'),
  to: day('Last day.'),
  fromValue: nullableOf(z.number(), 'Price at the start.'),
  toValue: nullableOf(z.number(), 'Price at the end.'),
});
const Periodic = z.object({
  asOfDate: day('Last observation.'),
  oneMonth: nullableOf(Window, 'Trailing month.'),
  threeMonth: nullableOf(Window, 'Trailing three months.'),
  ytd: nullableOf(Window, 'Since 1 January.'),
  oneYear: nullableOf(Window, 'Trailing year.'),
  sinceInception: nullableOf(Window, 'Since the first observation.'),
  sinceInceptionAnnualised: nullableOf(fraction, 'Since inception, annualised. Fraction.'),
});
const MonthlyRow = z.object({
  month: str('YYYY-MM.', '2026-11'),
  cumulativeReturn: nullableOf(fraction, 'Return of the month. Fraction.'),
  partial: d(
    z.boolean(),
    'True when the month is not complete or starts before the first observation.',
  ),
  from: nullableOf(isoDay, 'First day used, UTC day, YYYY-MM-DD.'),
  to: nullableOf(isoDay, 'Last day used, UTC day, YYYY-MM-DD.'),
});
const Apy = z.object({
  apy: nullableOf(fraction, 'Annualised, fraction.'),
  cumulativeReturn: nullableOf(fraction, 'Return over the window, fraction.'),
  days: d(z.number().nonnegative(), 'Days actually covered, may be fractional.'),
});

export const ReturnsReady = z.object({
  status: z.literal('ready'),
  slug: str('Vault slug.'),
  name: str('Product name.'),
  measure: d(z.string(), 'NAV or share price.'),
  source: str('Where the series comes from.'),
  asOfDate: day('Last observation.'),
  firstObservationDate: day('First observation.'),
  observations: int('Daily points used.'),
  gapDays: int('Days without an observation inside the series.'),
  rebasedAt: nat('Time the token rebased, when it did.'),
  apy7d: nullableOf(Apy, 'Trailing 7 days.'),
  apy30d: nullableOf(Apy, 'Trailing 30 days.'),
  periodic: Periodic,
  monthly: z.array(MonthlyRow),
  benchmark: nullableOf(
    z.object({
      label: str('Benchmark name.'),
      asOfDate: day('Last benchmark observation.'),
      fetchedAt: nat('Time of the benchmark snapshot.'),
      periodic: Periodic,
      monthly: z.array(MonthlyRow),
    }),
    'SOFR over the same windows. USD products only.',
  ),
});
export const ReturnsBackfilling = z.object({
  status: z.literal('backfilling'),
  slug: str('Vault slug.'),
  backfillProgress: d(z.number(), 'Share of the history read, 0 to 1.'),
});
export const ReturnsUnavailable = z.object({
  status: z.literal('unavailable'),
  slug: str('Vault slug.'),
  reason: str('Why there are no returns.'),
});
export const VaultReturns = z
  .discriminatedUnion('status', [ReturnsReady, ReturnsBackfilling, ReturnsUnavailable])
  .meta({
    id: 'VaultReturns',
    description: 'Returns of a vault. Backfilling and unavailable are answers, not errors.',
  });

export const VaultReturnsResponse = envelope(
  VaultReturns,
  metaWith(Meta, {
    benchmarkSource: nstr('Source of the benchmark, when the vault has one.'),
  }),
).meta({ id: 'VaultReturnsResponse' });

/* -------------------------------------------------------------------------------------------
 * Markets
 * ----------------------------------------------------------------------------------------- */

const MarketToken = z.object({
  address: str('Token address.'),
  symbol: str('Symbol.'),
  decimals: int('Decimals.'),
  priceUsd: usd('Price per token.'),
  productSlug: nstr('Slug of the tracked product this token is, when it is one.'),
});

const marketCommon = {
  id: str(
    'Stable id: chainId:marketId (Morpho), chainId:assetAddress (Tydro Core, and Compound with the Comet address, Euler with the vault address, Curvance with the lend token address) or pool-assetAddress (other Tydro pools such as tydro-euro-0x…, Aave and Spark pools such as aave-core-0x… and sparklend-0x…). The id of /markets/{id}.',
    '1:0x0000000000000000000000000000000000000000000000000000000000000000',
  ),
  chainId,
  chain: str('Chain name.'),
  url: str('Page on BearingInsider.'),
  supplyUsd: usd('Supplied.'),
  borrowUsd: usd('Borrowed.'),
  liquidityUsd: usd('Supplied minus borrowed.'),
  utilization: nullableOf(fraction, 'Borrowed over supplied, 0 to 1.'),
  supplyApy: rate('Supply APY, without incentives.'),
  borrowApy: rate('Borrow APY.'),
  small: d(z.boolean(), 'Under the market floor: rates are not shown in tables.'),
  ...licenceFields,
};

export const MorphoMarket = z
  .object({
    ...marketCommon,
    protocol: z.literal('morpho'),
    marketId: str('Morpho market id (32 bytes).'),
    loan: MarketToken,
    collateral: MarketToken,
    lltv: rate('Liquidation loan-to-value.'),
    oracle: str('Oracle address.'),
    irm: str('Interest rate model address.'),
    irmKind: d(
      z.enum(['adaptive-curve', 'none', 'unverified']),
      'adaptive-curve only for IRM addresses verified on-chain.',
    ),
    createdAt: nat('Creation time of the market.'),
    fee: rate('Protocol fee.'),
    supplyAssets: nullableOf(z.number(), 'Supplied, in loan-token units.'),
    borrowAssets: nullableOf(z.number(), 'Borrowed, in loan-token units.'),
    borrowApyAtTarget: rate('Borrow APY at 90% utilization.'),
    indexedBlock: nullableOf(z.number().int(), 'Block of the snapshot. Null when withheld.'),
    lastAccrualAt: nat('Last interest accrual.'),
  })
  .meta({ id: 'MorphoMarket' });

const PointsProgram = z.object({
  side: d(z.enum(['supply', 'borrow']), 'Who earns the points.'),
  name: str('Programme.'),
  symbol: str('Symbol.'),
  url: str('Merkl opportunity page.'),
});

const reserveFields = {
  ...marketCommon,
  asset: d(
    z.object({
      address: z.string(),
      symbol: z.string(),
      decimals: z.number().int(),
      priceUsd: usd('Price per token.'),
    }),
    'Reserve asset.',
  ),
  totalSupplied: nullableOf(z.number(), 'Supplied, in asset units.'),
  totalBorrowed: nullableOf(z.number(), 'Borrowed, in asset units.'),
  incentivesSupplyApr: rate('Live Merkl reward APR for suppliers. Simple interest.'),
  incentivesBorrowApr: rate('Live Merkl reward APR for borrowers. Simple interest.'),
  ltv: rate('Loan-to-value.'),
  liquidationThreshold: rate('Liquidation threshold.'),
  liquidationBonus: rate('Bonus on top of the collateral value, 0.075 is 7.5%.'),
  reserveFactor: rate('Share of interest kept by the protocol.'),
  supplyCap: nullableOf(z.number(), 'Supply cap in whole tokens. Null: no cap.'),
  borrowCap: nullableOf(z.number(), 'Borrow cap in whole tokens. Null: no cap.'),
  flags: z.object({
    active: z.boolean(),
    frozen: z.boolean(),
    paused: z.boolean(),
    borrowingEnabled: z.boolean(),
    usableAsCollateral: z.boolean(),
  }),
  contracts: z.object({
    aToken: z.string(),
    variableDebtToken: z.string(),
    oracleSource: z.string(),
  }),
  rateModel: nullableOf(
    z.object({
      strategy: str('Rate strategy contract.'),
      optimalUsageRatio: d(fraction, 'Utilization where the slope changes. Fraction.'),
      baseVariableBorrowRate: d(fraction, 'Borrow rate at zero utilization. Fraction.'),
      variableRateSlope1: d(fraction, 'Added rate up to the optimal utilization. Fraction.'),
      variableRateSlope2: d(fraction, 'Added rate above the optimal utilization. Fraction.'),
    }),
    'Interest rate model.',
  ),
  points: z.array(PointsProgram),
};

export const TydroReserve = z
  .object({
    ...reserveFields,
    protocol: z.literal('tydro'),
    historyUrl: str('Stored samples of this reserve: /api/v1/markets/aave/{id}/history.'),
  })
  .meta({ id: 'TydroReserve' });

export const AaveReserve = z
  .object({
    ...reserveFields,
    protocol: d(z.enum(['aave', 'spark']), 'aave: an Aave v3 pool on Ethereum. spark: SparkLend.'),
    pool: str(
      'Pool key: aave-core, aave-prime, aave-etherfi, aave-horizon or sparklend.',
      'aave-core',
    ),
    poolName: str('Pool name, for example Aave v3 Core.'),
    debtCeilingUsd: usd(
      'Isolation mode: debt ceiling when the reserve is isolated collateral, else null.',
    ),
    borrowableInIsolation: d(
      z.boolean().nullable(),
      'Borrowable against isolated collateral. Null when not read.',
    ),
  })
  .meta({ id: 'AaveReserve' });

const CompoundCollateral = z.object({
  asset: str('Collateral token address.'),
  symbol: str('Symbol.'),
  decimals: int('Decimals.'),
  priceUsd: usd('Price per token.'),
  borrowCollateralFactor: rate('Most that can be borrowed against it, as a share of its value.'),
  liquidateCollateralFactor: rate('Past this share of its value a position can be absorbed.'),
  liquidationPenalty: rate('Share of its value lost on absorption.'),
  supplyCap: nullableOf(
    z.number(),
    'Most the market accepts, in token units. 0: no new supply accepted.',
  ),
  totalSupplied: nullableOf(z.number(), 'Posted, in token units.'),
  totalSuppliedUsd: usd('Posted.'),
});

export const CompoundMarket = z
  .object({
    ...marketCommon,
    protocol: z.literal('compound'),
    comet: str('Comet contract address.'),
    name: str('Name of the Comet, for example Compound USDC.'),
    symbol: str('Symbol of the Comet, for example cUSDCv3.'),
    base: d(
      z.object({
        address: z.string(),
        symbol: z.string(),
        decimals: z.number().int(),
        priceUsd: usd('Price per token.'),
      }),
      'Base asset: the token lent and borrowed.',
    ),
    totalSupplied: nullableOf(z.number(), 'Supplied, in base units.'),
    totalBorrowed: nullableOf(z.number(), 'Borrowed, in base units.'),
    supplyApr: rate('Supply rate as a yearly simple rate.'),
    borrowApr: rate('Borrow rate as a yearly simple rate.'),
    baseBorrowMin: nullableOf(z.number(), 'Smallest borrow the market allows, in base units.'),
    paused: d(
      z
        .object({
          supply: z.boolean(),
          transfer: z.boolean(),
          withdraw: z.boolean(),
          absorb: z.boolean(),
          buy: z.boolean(),
        })
        .nullable(),
      'Pause flags of the Comet. Null when not read.',
    ),
    rateModel: nullableOf(
      z.object({
        supplyKink: d(fraction, 'Utilization where the supply slope changes.'),
        supplySlopeLow: d(
          z.number(),
          'Yearly simple rate added per unit of utilization up to the kink.',
        ),
        supplySlopeHigh: d(z.number(), 'Same, above the kink.'),
        supplyBase: d(z.number(), 'Supply rate at zero utilization.'),
        borrowKink: d(fraction, 'Utilization where the borrow slope changes.'),
        borrowSlopeLow: d(
          z.number(),
          'Yearly simple rate added per unit of utilization up to the kink.',
        ),
        borrowSlopeHigh: d(z.number(), 'Same, above the kink.'),
        borrowBase: d(z.number(), 'Borrow rate at zero utilization.'),
      }),
      'Kinked interest rate model, yearly simple rates.',
    ),
    collaterals: z.array(CompoundCollateral),
    carried: d(
      z.boolean(),
      'True when the last run failed for this Comet: its numbers are from an earlier block.',
    ),
  })
  .meta({ id: 'CompoundMarket' });

export const EulerMarket = z
  .object({
    ...marketCommon,
    protocol: z.literal('euler'),
    vault: str('Vault address.'),
    name: str('Vault name.'),
    asset: d(z.object({ address: z.string(), symbol: z.string() }), 'Asset the vault lends.'),
    entity: nstr('Curator named in Euler labels.'),
    maxBorrowLtv: rate('Highest borrow LTV among the accepted collaterals.'),
    collateralSymbols: d(z.array(z.string()), 'Symbols of the accepted collaterals.'),
  })
  .meta({ id: 'EulerMarket' });

const CurvanceTokenFacts = z.object({
  address: str('cToken address.'),
  asset: d(
    z.object({
      address: z.string(),
      symbol: z.string(),
      decimals: z.number().int(),
      priceUsd: usd('Price per token.'),
    }),
    'Underlying asset.',
  ),
});

export const CurvanceMarket = z
  .object({
    ...marketCommon,
    protocol: z.literal('curvance'),
    market: str('Market name: the two underlying assets.'),
    manager: str('Market manager contract address.'),
    token: d(CurvanceTokenFacts, 'The lend token: what lenders deposit and borrowers take.'),
    collateral: d(CurvanceTokenFacts, 'The other token of the market, borrowed against.'),
    state: d(
      z.enum(['open', 'paused', 'matured', 'deposits-paused']),
      'open; paused (redemptions and liquidations frozen by the manager); matured (principal-token collateral past maturity); deposits-paused.',
    ),
    totalAssets: nullableOf(z.number(), 'Deposited, in underlying units.'),
    debt: nullableOf(z.number(), 'Borrowed, in underlying units.'),
    debtCap: nullableOf(z.number(), 'Most that can be borrowed, in underlying units.'),
    interestFee: rate('Share of interest kept by the protocol.'),
    borrowApr: rate('Borrow rate as a yearly simple rate.'),
    supplyApr: rate('Supply rate as a yearly simple rate.'),
    maxLtv: rate('Borrow limit against the collateral token.'),
    liquidationLtv: rate('LTV where liquidation starts, with the collateral token.'),
    hardLiquidationLtv: rate('LTV of hard liquidation, with the collateral token.'),
    liquidationBonus: rate('Liquidator bonus as a share of the repaid debt.'),
    liquidationBonusMax: rate('Highest liquidator bonus in an auction.'),
    closeFactor: rate('Share of the debt a liquidation may repay.'),
    collateralCap: nullableOf(
      z.number(),
      'Most collateral shares that may be posted, of the collateral token. 0: closed.',
    ),
    expiry: nat('Maturity of the principal-token collateral, when there is one.'),
    flags: z.object({
      redeemPaused: z.boolean(),
      liquidationPaused: z.boolean(),
      transferPaused: z.boolean(),
      mintPaused: z.boolean(),
      borrowPaused: z.boolean(),
      collateralizationPaused: z.boolean(),
    }),
    blockNumber: d(z.number().int(), 'Block the market was read at.'),
    carried: d(
      z.boolean(),
      'True when the last run failed for this market: its numbers are from an earlier block.',
    ),
  })
  .meta({ id: 'CurvanceMarket' });

export const Market = z
  .discriminatedUnion('protocol', [
    MorphoMarket,
    TydroReserve,
    AaveReserve,
    CompoundMarket,
    EulerMarket,
    CurvanceMarket,
  ])
  .meta({
    id: 'Market',
    description:
      'A lending market: Morpho (morpho), a Tydro reserve (tydro), an Aave v3 or SparkLend reserve (aave, spark), a Compound v3 market (compound), an Euler v2 vault (euler) or a Curvance lend token (curvance). The protocol field says which.',
  });
export const MARKET_PROTOCOL_IDS = MARKET_PROTOCOLS;

export const MarketListResponse = envelope(z.array(Market), ListMeta).meta({
  id: 'MarketListResponse',
});
export const MarketResponse = envelope(
  Market,
  metaWith(Meta, {
    blockNumber: nullableOf(
      z.number().int(),
      'Block the market was read at: Tydro, Aave, Spark, Compound, Curvance and Euler. Null for Morpho, and for an Euler row whose figures came from Euler’s API.',
    ),
  }),
).meta({ id: 'MarketResponse' });

const ReservePoint = z.object({
  at: at('Time of the sample.'),
  supplyApy: rate('Supply APY, without incentives.'),
  borrowApy: rate('Borrow APY.'),
  utilization: nullableOf(fraction, 'Borrowed over supplied, 0 to 1.'),
  suppliedUsd: usd('Supplied.'),
  borrowedUsd: usd('Borrowed.'),
});
export const ReserveHistoryResponse = envelope(
  z.array(ReservePoint),
  metaWith(Meta, {
    id: str('Reserve id.'),
    symbol: str('Reserve symbol.'),
    from: at('Start of the window.'),
    to: at('End of the window.'),
    count: int('Points returned.'),
  }),
).meta({ id: 'ReserveHistoryResponse' });

/* -------------------------------------------------------------------------------------------
 * Events and incidents
 * ----------------------------------------------------------------------------------------- */

export const Event = z
  .object({
    id: int('Event id.'),
    category: d(z.enum(['incident', 'change']), 'incident or change.'),
    kind: str('Kind of event, for example apy-drop or control-change.'),
    productSlug: str('Vault slug.'),
    url: str('Page on BearingInsider.'),
    chainId: nullableOf(z.number().int(), 'Chain of the event.'),
    chain: nstr('Chain name.'),
    at: at('Time of the event.'),
    blockNumber: nullableOf(z.number().int(), 'Block of the event, for on-chain sources.'),
    txHash: nstr('Transaction of the event, for on-chain sources.'),
    source: d(z.enum(EVENT_SOURCE_IDS), 'Where the event was detected.'),
    title: nstr('One-line description. Null when withheld.'),
    details: nullableOf(
      z.record(z.string(), z.unknown()),
      'Evidence the detector recorded. The keys depend on kind and are the detector’s own, so they do not follow the unit conventions of the other fields; see the methodology. Null when withheld.',
    ),
    ...licenceFields,
  })
  .meta({ id: 'Event' });
export const EventListResponse = envelope(z.array(Event), ListMeta).meta({
  id: 'EventListResponse',
});

export const CuratedIncident = z
  .object({
    id: str('Stable id.'),
    date: day('Date of the incident.'),
    dateNote: nstr('Set when the date is inferred from the source rather than stated.'),
    title: str('Title.'),
    summary: str('What happened, as the sources state it.'),
    impact: str('Impact, as the sources state it.'),
    status: str('Status at the time we verified it.'),
    verifiedOn: day('Day we checked the sources.'),
    sources: d(
      z.array(z.object({ label: z.string(), url: z.string() })),
      'Sources, each fetched and checked.',
    ),
    providers: d(z.array(z.enum(PROVIDER_IDS)), 'Providers the incident is listed under.'),
    productSlugs: d(z.array(z.string()), 'Tracked products the sources name.'),
    morphoVaults: z.array(z.object({ name: z.string(), chainId, slug: z.string() })),
    curators: z.array(
      z.object({
        name: z.string(),
        note: nstr('Set when the source states the curator had no exposure.'),
      }),
    ),
    url: str('Page on BearingInsider.'),
  })
  .meta({ id: 'CuratedIncident' });
export const CuratedListResponse = envelope(z.array(CuratedIncident), ListMeta).meta({
  id: 'CuratedListResponse',
});

/* -------------------------------------------------------------------------------------------
 * Aggregates
 * ----------------------------------------------------------------------------------------- */

export const Provider = z
  .object({
    id: d(z.enum(PROVIDER_IDS), 'Provider id.'),
    name: str('Name.'),
    role: str('What the provider does.'),
    url: str('Provider site.'),
    about: str('Short description.'),
    dataSources: d(z.array(z.string()), 'Where we read its data from.'),
    page: str('Page on BearingInsider.'),
    products: int('Tracked products.'),
    listedProducts: nullableOf(
      z.number().int(),
      'Products above the TVL floor. Null when withheld.',
    ),
    tvlUsd: usd('Measured TVL of the products.'),
    chains: d(z.array(chainId), 'Chain ids.'),
    medianApy: rate('Median net APY of the listed products.'),
    curators: z.array(
      z.object({ name: z.string(), tvlUsd: usd('Measured TVL.'), products: int('Products.') }),
    ),
    backfillProgress: d(z.number(), 'Mean share of history read for on-chain products, 0 to 1.'),
    withheld: d(
      z.array(z.string()),
      'Fields that are null because the provider’s figures come from a source that does not allow redistribution yet.',
    ),
    lendingMarket: nullableOf(
      z.object({
        reserves: int('Reserves.'),
        listedReserves: int('Reserves above the market floor.'),
        suppliedUsd: usd('Supplied.'),
        borrowedUsd: usd('Borrowed.'),
        blockNumber: int('Block of the read.'),
      }),
      'Tydro only.',
    ),
  })
  .meta({ id: 'Provider' });
export const ProviderListResponse = envelope(z.array(Provider), ListMeta).meta({
  id: 'ProviderListResponse',
});

const Group = z.object({
  key: str('Group key.'),
  label: str('Group label.'),
  products: int('Products.'),
  tvlUsd: usd('Measured TVL.'),
  unmeasuredProducts: int('Products with unknown TVL.'),
  medianApy: rate('Median net APY.'),
});

export const Overview = z
  .object({
    trackedTvlUsd: usd('Measured products plus Tydro supplied.'),
    productsTvlUsd: usd('Measured products only.'),
    tydroSuppliedUsd: usd('Supplied to the Tydro lending market.'),
    products: int('Tracked products.'),
    listedProducts: int('Products above the TVL floor.'),
    measuredProducts: int('Products with known TVL.'),
    unmeasuredProducts: int('Products with unknown TVL.'),
    unmeasuredBy: z.object({
      backfill: int('History still being indexed.'),
      noNav: int('No NAV feed or update.'),
      noPrice: int('No USD price.'),
      withheld: int('TVL withheld because its source does not allow redistribution yet.'),
    }),
    medianApy: rate('Median net APY.'),
    apyCount: int('Products with an APY.'),
    curators: int('Curators.'),
    chains: d(z.array(chainId), 'Chain ids with tracked products.'),
    byProvider: z.array(Group),
    byCategory: z.array(Group),
    byChain: z.array(Group),
    tvlChange30d: nullableOf(
      z.object({
        change: rate('Change in tracked TVL over 30 days.'),
        providers: d(z.array(z.string()), 'Providers the change is counted over.'),
      }),
      'Only with history.',
    ),
    tvlHistory: nullableOf(
      z.object({
        range: d(z.enum(['90d', '1y', 'all']), 'Range asked for.'),
        unit: str('Unit of the values.'),
        note: str('How to read the grid and the nulls.'),
        dates: d(z.array(isoDay), 'Grid, UTC days.'),
        series: z.array(
          z.object({
            provider: z.string(),
            label: z.string(),
            firstObservationDate: day('First observation of the provider.'),
            values: d(
              z.array(z.number().nullable()),
              'TVL per date in USD. Null: no observation yet, not zero.',
            ),
          }),
        ),
      }),
      'Per-provider TVL history. Null unless history is asked for.',
    ),
  })
  .meta({ id: 'Overview' });
export const OverviewResponse = envelope(Overview, Meta).meta({ id: 'OverviewResponse' });

const TbillPoint = z.object({
  date: day('Day of the Treasury curve.'),
  couponYield: d(fraction, 'Coupon-equivalent yield of the 13-week bill. Fraction.'),
  apy: d(fraction, 'The coupon-equivalent yield as an APY, assuming the bill is rolled. Fraction.'),
  curve: d(
    z.object({
      w4: nullableOf(fraction, '4-week yield. Fraction.'),
      w8: nullableOf(fraction, '8-week yield. Fraction.'),
      w13: nullableOf(fraction, '13-week yield. Fraction.'),
      w26: nullableOf(fraction, '26-week yield. Fraction.'),
      w52: nullableOf(fraction, '52-week yield. Fraction.'),
    }),
    'Treasury par yield curve points.',
  ),
});
const SofrPoint = z.object({
  date: day('Effective date.'),
  rate: d(fraction, 'SOFR. Fraction.'),
});
const benchmark = <P extends z.ZodType>(point: P) =>
  z.object({
    name: str('Benchmark name.'),
    source: str('Publisher.'),
    sourceUrl: nstr('Where the data is published.'),
    fetchedAt: nat('Time of the snapshot.'),
    latest: nullableOf(point, 'Latest observation.'),
    series: nullableOf(z.array(point), 'Daily series. Null when series=false.'),
  });
export const Benchmarks = z
  .object({ tbill: benchmark(TbillPoint), sofr: benchmark(SofrPoint) })
  .meta({ id: 'Benchmarks' });
export const BenchmarksResponse = envelope(
  Benchmarks,
  metaWith(Meta, {
    from: nullableOf(isoDay, 'First day of the series window. Null without series.'),
    to: nullableOf(isoDay, 'Last day of the series window. Null without series.'),
  }),
).meta({ id: 'BenchmarksResponse' });

export type VaultRowDto = z.output<typeof VaultRow>;
export type VaultDetailDto = z.output<typeof VaultDetail>;
export type MarketDto = z.output<typeof Market>;
export type MorphoMarketDto = z.output<typeof MorphoMarket>;
export type TydroReserveDto = z.output<typeof TydroReserve>;
export type AaveReserveDto = z.output<typeof AaveReserve>;
export type CompoundMarketDto = z.output<typeof CompoundMarket>;
export type EulerMarketDto = z.output<typeof EulerMarket>;
export type CurvanceMarketDto = z.output<typeof CurvanceMarket>;
export type EventDto = z.output<typeof Event>;
export type CuratedIncidentDto = z.output<typeof CuratedIncident>;
export type ProviderDto = z.output<typeof Provider>;
export type OverviewDto = z.output<typeof Overview>;
export type BenchmarksDto = z.output<typeof Benchmarks>;
export type VaultReturnsDto = z.output<typeof VaultReturns>;
export type ReturnsReadyDto = z.output<typeof ReturnsReady>;
export type ReservePointDto = z.output<typeof ReservePoint>;
export type SeriesPointDto = z.output<typeof SeriesPoint>;
export type VaultSourceDto = z.output<typeof VaultSource>;
export type ApiContractFactsDto = z.output<typeof ApiContractFacts>;
export type TbillPointDto = z.output<typeof TbillPoint>;
export type SofrPointDto = z.output<typeof SofrPoint>;
