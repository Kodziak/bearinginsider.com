# API contract, v1

Status: frozen for v1 on 2026-12-08, before `API_PUBLIC` is turned on. The schemas in `packages/core/src/api/` are the source of truth. `packages/core/openapi.json` is generated from them (`bun run --cwd packages/core openapi`), and the route builders in `apps/web/src/lib/api/` are typed against them, so a drift fails `tsc`. Within v1 only additive changes are allowed.

The product rule holds for every field: facts with a source and an as-of time, no ratings, scores or recommendations. Not investment advice.

## Conventions

| Topic        | Rule                                                                                                                                                                                                                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Key casing   | camelCase everywhere: `data`, `meta` and the query parameters (`minTvl`, `sort=supplyApy`). No snake_case.                                                                                                                                                                                  |
| Rates        | A fraction: `0.0642` is 6.42%. Applies to APY, APR, fees, shares, utilization, LTV, returns and benchmark rates. A percent never appears in a response. The one exception is `Event.details`, the detector's own evidence (it has keys such as `changePct`); it is documented as free-form. |
| APY or APR   | A field says which in its name or in a `unit` field. `netApy`, `baseApy`, `totalApy`, `supplyApy`, `borrowApy` are APYs (compounded). `incentivesSupplyApr`, `merkl.apr` and incentives with `unit: "apr"` are simple interest, not compounded.                                             |
| Money        | USD unless the name says otherwise: `tvlUsd`, `supplyUsd`, `netFlows30dUsd`. Amounts in token units are named for it: `supplyAssets`, `totalSupplied`, `supplyTokens`, `minDepositTokens`. Money is rounded to whole USD, rates to 6 decimals.                                              |
| Instants     | ISO 8601 UTC with milliseconds, `2026-12-05T12:11:26.481Z`. Field names end in `At` (`generatedAt`, `createdAt`, `checkedAt`) or are `asOf`. Never epoch seconds or milliseconds. Upstream times (Accountable, Euler, Merkl, contract facts) are normalised to this in the API layer.       |
| Days         | `YYYY-MM-DD`, UTC. Field names are `date`, `from`, `to`, `*Date` (`asOfDate`, `firstObservationDate`) or `*On` (`verifiedOn`). A day is never a datetime. In `meta`, `asOf` is always an instant: a day-based series reports midnight UTC of its last day.                                  |
| Durations    | A number with the unit in the name: `timelockSeconds`, `minDelaySeconds`, `ageSeconds`, `days`.                                                                                                                                                                                             |
| Nullability  | A key is never omitted. Unknown or not applicable is `null`, and a description says when. Null is never zero. Optional `meta` keys do not exist: each endpoint's `meta` is fixed.                                                                                                           |
| Ids          | Products: `slug`, for example `midas-mfone`. Contracts, fact rows and markets: `chainId:address` (Morpho markets: `chainId:marketId`), for example `57073:0x0200c290...`. The URLs of the website keep `chainId-address`; the API accepts both forms in a path and answers with the colon.  |
| Addresses    | As stored: lowercase for EVM chains. Every address sits beside a `chainId`.                                                                                                                                                                                                                 |
| Envelope     | `{ data, meta }`. `meta` is the shared `Meta` schema (`ListMeta` for lists, which adds `total`, `limit`, `offset`): `source`, `asOf`, `generatedAt`, `docs`, `attribution`, `withheld`. Extra keys are per endpoint and typed.                                                              |
| Lists        | `data` is an array. `meta` has `total` (matches before paging), `limit` (default 50, max 500) and `offset`. Every list endpoint takes `limit` and `offset`: vaults, markets, events, curated incidents, providers.                                                                          |
| Booleans     | Query booleans take `true` or `false` (`series`).                                                                                                                                                                                                                                           |
| Series       | History endpoints are not paged. They are bounded by a window of at most 730 days and report `meta.from`, `meta.to` and `meta.count`.                                                                                                                                                       |
| Errors       | `{ error: { code, message, issues? } }`. Codes: `invalid_request` (400), `not_found` (404), `uri_too_long` (414), `rate_limited` (429), `invalid_key` (401), `method_not_allowed` (405), `unavailable` (503), `internal_error` (500).                                                       |
| Unknown keys | Clients must ignore keys they do not know. Objects in the OpenAPI document are open, because additive changes can come within v1.                                                                                                                                                           |

## Size caps

- `limit`: default 50, at most 500. Larger values answer 400.
- History range: at most 730 days between `from` and `to`. A missing `to` is now; a missing `from` is 730 days before `to`. A longer range answers 400 `invalid_request`. This holds for `/vaults/{slug}/history`, `/markets/aave/{id}/history` and the benchmark series.
- Comparison lists (`compare`-like parameters): none exist in v1. The cap is 5 (`COMPARE_MAX` in `@bearing/core/api`) for when the MCP or a later endpoint adds one.
- Query string: more than 2048 bytes answers 414 `uri_too_long`, on every route including `openapi.json`.

## Breaking changes against the pre-freeze API

Nothing was public, so these cost nobody. They are listed for the SDK, MCP and docs work.

1. All data keys are camelCase. `tvl_usd` is `tvlUsd`, `net_apy` is `netApy`, and so on. Sort values: `supply_apy` and `borrow_apy` are `supplyApy` and `borrowApy`.
2. `/vaults` lost the top-level `generatedAt`, `methodologyVersion`, `sources` and `vaults`. The body is `{ data, meta }`; `methodologyVersion` and `sources` are in `meta`. `ok()` no longer needs its `top` argument.
3. `/vaults` and `/markets` default to 50 rows and stop at 500 (were: unlimited by default, max 1000 and 2000). `/events` default is 50 (was 100), max 500 (was 1000), and it now has `offset`. Curated incidents and providers are paged too.
4. `meta.count` is gone from events and curated incidents (use `meta.total`). History keeps `count`.
5. Percent fields are gone from benchmarks: `w13_percent`, `curve_percent` and sofr `percent` are removed. T-bill points are `{ date, couponYield, apy, curve: { w4, w8, w13, w26, w52 } }`, all fractions. SOFR points are `{ date, rate }`.
6. `series` in benchmarks is `null` (was omitted) when `series=false`. The default window is the last 730 days (was everything).
7. Vault detail: `coverage` is `backfillComplete` (progress is `backfillProgress`, as on every row); `yield` is `yieldBasis` with only `source`, `basis` and `merkl` (the numbers are on the row, so `totalApy` is `null` when incentives are not tracked, as on the list: it was a non-null number inside `yield`); `tvl_gap` moved to every row as `tvlGap`; `url` is on every row.
8. Incentives: `value` is `rate`; `in_total` is `inTotal`; `source_url` is `sourceUrl`; every incentive has `note`, `amount` and `sourceUrl` (rows had fewer). `incentives_apr` on a row is `incentivesRate` (it sums APY and APR items, so it is not an APR).
9. `access` has one shape for every provider, with `null` for what does not apply. `asOf`, `maturesAt`, `depositClosesAt`, `setAt` are ISO instants.
10. Times: `liveSince`, `withdrawals.last`, Euler and Accountable times, `merkl.endsAt` are normalised to ISO (some were upstream strings or epoch ms). Feed facts: `updatedAt` is ISO (was Unix seconds).
11. Returns: `return` is `cumulativeReturn`; `as_of` is `asOfDate`; `first_observation` is `firstObservationDate`. `meta.asOf` of returns, history, benchmarks and curated incidents is an instant (was a day). Curated `verifiedAt` (a day) is `verifiedOn`.
12. Ids: market and reserve ids are `chainId:address` (was `chainId-address`); the dashed form is still accepted in paths. Contracts and fact rows have an `id` (`chainId:address`).
13. `meta` keys: `/vaults/{slug}` `onChainAsOf`, `/markets/{id}` `blockNumber` and returns `benchmarkSource` are always present (null when not applicable). Reserve history drops `latestApy` and `supplyApyExcludesIncentives` (the description says APYs exclude incentives) and gains `from` and `to`. Events and benchmarks lose the free-text `meta.note`.
14. Contract facts keep the shape of `@bearing/core` (`contract-facts`), complete, with `chainId` and `blockNumber` beside each row.

## Field glossary

Types: `fraction` is a number where 0.0642 is 6.42%. `iso` is an instant. `day` is `YYYY-MM-DD`. `?` means nullable.

### Vault row (`/vaults`, and the base of `/vaults/{slug}`)

| Field                 | Type                             | Meaning                                                                                                                                                                                                                                |
| --------------------- | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `slug`                | string                           | Stable id of the product.                                                                                                                                                                                                              |
| `name`, `curator?`    | string                           | Product name. Curator or manager; Midas is its own issuer.                                                                                                                                                                             |
| `provider`            | enum                             | `midas`, `accountable`, `morpho`, `avant`, `atoma`, `lagoon`, `euler`, `kamino`, `upshift`, `nest`, `ember`, `pareto`, `wildcat`, `concrete`, `sky`, `ethena`, `spark`, `maple`, `fluid`, `circle`, `centrifuge`, `tydro`, `curvance`. |
| `category`            | enum                             | What the yield comes from, as the issuer describes it. A label, not a rating.                                                                                                                                                          |
| `chains`              | int[]                            | Chain ids.                                                                                                                                                                                                                             |
| `denomination`        | enum                             | Unit the product is quoted in.                                                                                                                                                                                                         |
| `url`                 | string                           | Page on BearingInsider.                                                                                                                                                                                                                |
| `tvlUsd?`             | number, USD                      | Total value locked. Null when unknown; `tvlGap` says why.                                                                                                                                                                              |
| `tvlGap?`             | `backfill`, `no-nav`, `no-price` | Why `tvlUsd` is null.                                                                                                                                                                                                                  |
| `netApy?`             | fraction                         | Net APY. Midas: annualised 30-day NAV change. Accountable: as reported. Morpho: realized 30-day APY after fees, without rewards. See `apySource`.                                                                                      |
| `apySource?`          | enum                             | Where `netApy` comes from.                                                                                                                                                                                                             |
| `capacityUsed?`       | fraction                         | Share of the stated capacity in use.                                                                                                                                                                                                   |
| `netFlows30dUsd?`     | number, USD                      | Mints minus burns or deposits minus withdrawals over 30 days.                                                                                                                                                                          |
| `dataSource`          | enum                             | Where the headline numbers come from.                                                                                                                                                                                                  |
| `backfillProgress`    | fraction                         | Share of history the indexer has read. 1 for API-sourced products.                                                                                                                                                                     |
| `incentivesTracked?`  | boolean                          | False: only the base is known, no total. Null when there is no APY.                                                                                                                                                                    |
| `baseApy?`            | fraction                         | Yield without incentives.                                                                                                                                                                                                              |
| `incentivesRate?`     | fraction                         | Sum of the incentives inside `totalApy`. Null when not tracked.                                                                                                                                                                        |
| `totalApy?`           | fraction                         | `baseApy` plus counted incentives. Null when not tracked.                                                                                                                                                                              |
| `incentives`          | Incentive[]                      | `name`, `form` (`points`, `token`, `unknown`), `rate?` (fraction), `unit` (`apy` or `apr`), `inTotal`, `note?`, `amount?`, `sourceUrl?`.                                                                                               |
| `curators`            | string[]                         | Every curator credited, first one is `curator`. Empty when none.                                                                                                                                                                       |
| `asOf?`               | iso                              | Read time behind `tvlUsd` and `netApy`: the provider snapshot, or the oldest indexer head of the product's chains.                                                                                                                     |
| `apyWindows?`         | object                           | `d1?`, `d7?`, `d30?` (fractions) from the same series as `netApy`; `observed?` gives the two observations behind d7 and d30 (`from`, `to`, `days`, `cumulative`). Null for one-rate sources.                                           |
| `tvlHeldInListedUsd?` | number, USD                      | Part of `tvlUsd` that is shares of other listed products (fund of funds). Totals leave it out.                                                                                                                                         |
| `belowHigh?`          | object                           | `pct` (fraction of the 90-day high) and `highAt` (day), when the latest price is over 1% below the 90-day high. A fact, not a verdict.                                                                                                 |
| `apyOutlier?`         | boolean                          | `netApy` below 0 or above 25%, or positive while the return since launch is negative. Null when `netApy` is null.                                                                                                                      |

`/vaults` filters: `provider`, `category`, `chain`, `minTvl`, `denomination`, `curator` (case-insensitive substring of `curators`), `minApy`, `maxApy` (fractions on `netApy`). Sorts: `tvl`, `apy`, `apy1d`, `apy7d`, `apy30d`, `flows`, `name`, `asOf`. Filters and sorts run after withholding, so they never reveal a withheld figure.

### Vault detail (adds to the row)

`backfillComplete`; `yieldBasis?` (`source`, `basis`, `merkl?` with `apr`, `endsAt?`, `nativeApr?`, `url`, `fetchedAt`); `access` (provider access facts, uniform, null where not applicable); `price` (`label`, `source`, `change30d?` as a fraction, `points`); `holders?` (`count`, `top10Share`, `largestShare` as fractions); `supplyTokens?`; `liveSince?`; `withdrawals?` (`count`, `last?`); `morpho?` (Morpho vaults: `version`, fees as fractions, `timelockSeconds?`, `apy` windows `d1 d7 d30 d90` as fractions, `allocations`); `nest?` (Nest vaults: `address`, `accountant?`, `teller?`, `chains`, `depositAssets`, `holders?`, `targetApy?`, Nest's own `navApy` and `compositionApy` windows `d7 d30 sec30d`, `composition`, `heldInNest` in USD, `liquiditySchedule` of `date`, `businessDays?`, cumulative `usd`, `fetchedAt`); `contracts` (`id`, `chainId`, `role`, `address`, `explorerUrl?`, `startBlock`, `syncedToBlock?`, `backfillProgress`); `contractFacts` (`contracts` and `admins`, each `id`, `chainId`, `address`, `blockNumber?`, `checkedAt`, `facts`). `meta.onChainAsOf` is the oldest chain head time.

### History and returns

- `/vaults/{slug}/history`: `data` is `{ date, value }[]`. `meta`: `slug`, `metric` (`price`, `tvl`, `flows`), `status` (`ready`, `backfilling`, `unavailable`), `unit`, `description`, `note?`, `from`, `to`, `count`. `status` is a fact about the series, not an error.
- `/vaults/{slug}/returns`: `data.status` is `ready`, `backfilling` (with `backfillProgress`) or `unavailable` (with `reason`), HTTP 200 in all three. Returns are fractions: `cumulativeReturn`, `apy` (annualised), `sinceInceptionAnnualised`. Windows carry `from` and `to` days and the start and end price.

### Markets

One row per lending market, told apart by `protocol`: `morpho` (id `chainId:marketId`), `tydro` (every pool on Ink; `chainId:asset`, or `tydro-euro-asset` in the Euro pool), `aave` (Aave v3 pools on Ethereum: Core, Prime, EtherFi, Horizon; id `<pool>-asset`, `pool` field `aave-core` etc.), `spark` (SparkLend, id `sparklend-asset`), `compound` (Compound v3, `chainId:comet address`), `euler` (Euler v2 vault, `chainId:vault address`), `curvance` (a lend token, `chainId:cToken address`). `url` is the page of the market on the site. `/markets/{id}` finds every id the list returns. Aave and Spark reserves have the Tydro fields without `historyUrl`, plus `pool`, `poolName`, `debtCeilingUsd`, `borrowableInIsolation`. Compound adds `comet`, `base`, `supplyApr`, `borrowApr`, `rateModel`, `collaterals[]` (collateral factors, penalty, cap). Euler adds `vault`, `asset`, `entity`, `maxBorrowLtv`, `collateralSymbols`; its figures are `euler-api` and withheld. Morpho rows are licensed per figure: totals, rates and fee read on-chain are `on-chain`; USD amounts also carry the loan price source (Chainlink `on-chain`, CoinGecko `coingecko`); `createdAt` is `morpho-api`. Curvance adds `token`, `collateral`, `state`, debt and caps, LTV and liquidation limits, `flags`, `blockNumber`. New values of `protocol` are additive; clients accept ones they do not know. `meta.blockNumber` of `/markets/{id}` is null for Morpho and Euler.

Common: `id` (`chainId:...`), `chainId`, `chain`, `url`, `supplyUsd`, `borrowUsd`, `liquidityUsd`, `utilization`, `supplyApy`, `borrowApy`, `small`. `supplyApy` excludes incentives. Morpho adds tokens, `lltv`, `oracle`, `irm`, `fee`, `borrowApyAtTarget`, `createdAt`, `lastAccrualAt`. Tydro adds `asset`, caps in whole tokens, `ltv`, `liquidationThreshold`, `liquidationBonus`, `reserveFactor` (fractions), `incentivesSupplyApr`, `incentivesBorrowApr` (simple interest), `flags`, `contracts`, `rateModel` (fractions), `points`. Reserve history points: `at`, `supplyApy`, `borrowApy`, `utilization`, `suppliedUsd`, `borrowedUsd`.

### Events, incidents, aggregates

- Event: `id`, `category` (`incident`, `change`), `kind`, `productSlug`, `at`, `source`, `title`, `details` (free-form evidence, see conventions).
- Curated incident: `date` and `verifiedOn` are days; `sources` each carry a label and URL; `dateNote` is set when the date is inferred.
- Provider: `tvlUsd`, `medianApy`, `backfillProgress`, `curators[]`, `lendingMarket?` (Tydro only).
- Overview: `trackedTvlUsd` is measured products plus Tydro supplied; groups by provider, category and chain; `tvlHistory?` is a grid of days with `null` meaning "no observation yet", not zero.
- Benchmarks: `tbill` and `sofr`, each `name`, `source`, `sourceUrl?`, `fetchedAt?`, `latest?`, `series?`. All rates are fractions.

## Licensing and withheld fields

Some figures come from third-party APIs whose terms do not clearly allow redistribution. The public API and the MCP server, which reuse the same builders, withhold them until permission exists.

- The policy is one constant, `LICENCE` in `packages/core/src/api/licence.ts`: per source `{ public, attribution?, url? }`. Flipping `public` to `true` brings the figures back. No version change: every gateable field is already nullable in the schema, so the shape does not move.
- Default: `on-chain`, `us-treasury`, `ny-fed-sofr` (with the New York Fed copyright line), `merkl` (with "Incentive data: Merkl") and `sourcify` are public. `nest-api`, `kamino-api` and `atoma-api` are public with an attribution line (their terms do not address the data; policy 2026-12-12). `morpho-api`, `upshift-api`, `coingecko`, `euler-api`, `lagoon-api`, `accountable-api` and `ember-api` are not. `wildcat-onchain` (Wildcat market contracts on Ethereum and Plasma, read by our indexer) is public with an attribution line.
- A withheld figure is `null` (an empty array for lists). A row is never dropped: a vault listed from a gated API keeps its name, provider, chain, curator, address and on-chain numbers.
- A figure built from several sources is withheld when any of them is gated. Morpho TVL in USD is an on-chain amount times Morpho's own asset price, so it is withheld; Morpho APY is served only on rows the on-chain overlay refreshed (`dataSource: "on-chain"`).
- Upshift and Ember rows take their sources per figure. For a vault on an EVM chain we read (Ethereum, Monad), these are `on-chain`: TVL (total assets read from the vault contract times a Chainlink USD price; with a CoinGecko price it stays withheld), the share-price series behind `apyWindows`, history and returns, the APY once that series covers the vault's default window (7 or 30 days for Upshift, 30 for Ember), and Ember's `capacityUsed` when every open chain is read. An Ember vault that also lives on Sui, Base or Pharos keeps Ember's TVL. Everything else (names, rewards, Ember's held-in-vaults figure, and vaults on Solana, Stellar, Sui, Pharos and the other chains we do not read) stays `upshift-api` or `ember-api`. `sources` says which on each row.
- Every vault row, market, event carries `withheld: string[]` (field paths nulled for licence reasons, for example `tvlUsd`, `access.permissionLevel`) and `sources`: `{ field, source }` pairs for each figure still present, so a consumer can tell `on-chain` from third-party. A field that is null and not in `withheld` is unknown, not withheld.
- Every response has `meta.attribution` (always "Data: BearingInsider, https://bearinginsider.com", plus the line of each public third-party source whose figures are in the response) and `meta.withheld`: the sources whose figures were left out of this response.
- Aggregates (`/overview`, `/providers`) count only figures that may be served. A provider whose source is gated has `null` totals and lists them in its `withheld`; `unmeasuredBy.withheld` counts the products whose TVL is withheld. Filters and sorts run on the gated values, so the order does not give a withheld figure away.
- History and returns of a product whose price series is third-party answer `status: "unavailable"` with a note; `meta.withheld` names the source.
- Third-party logos, curator logos and CoinGecko peg prices are not in any response. Curator names are, as facts.
- `Event.title` and `Event.details` are `null` for events detected from a gated API (see `Event.source`).

## Where each thing lives

- Schemas: `packages/core/src/api/` (`common.ts`, `query.ts`, `responses.ts`, `openapi.ts`). Export: `@bearing/core/api`.
- Committed document: `packages/core/openapi.json`. A test fails when it differs from the generated one.
- Builders: `apps/web/src/lib/api/*.ts`, return types are the schema types.
- Fixtures: `apps/web/src/lib/api/samples.ts`; the test `contract.test.ts` parses each against its schema and requires an exact match, so an undocumented field fails.
- Live check: `bun apps/web/scripts/api-contract-check.mjs [baseUrl]`.
