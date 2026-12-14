# Indexing design (2026-12-04)

Status: skeleton running. Implemented: registry sync, RPC pool, logs forward and backfill lanes, Accountable API snapshots. Stubs: evm-state, asset-flows, derive.

Goal: one indexer that follows every registered vault forward and backfills each vault from its deployment block. The trigger is simply adding the vault to the registry, with no manual backfill command.

## 1. What we port from nuanze, and what changes

Kept as is:

- `Pipeline` classes with `poll()`, a `Scheduler` with per-pipeline timers, and a `StateManager` over a state table.
- Errors throw, `runOnce` records them, and the cursor stays put.
- Cursors advance only after the DB write succeeds.
- Idempotent upserts everywhere, so re-running any range is safe.
- Writes happen in short transactions with `pg_try_advisory_xact_lock` as single-writer defense. Locks are never held across network calls.
- A CLI with `start`, `backfill`, `status` and `verify`.
- A gap watchdog.

Changed for EVM:

- **State is keyed per source, not per pipeline.** nuanze has one `indexer_state` row per pipeline and runs backfill by hand. Here each (pipeline, chain, contract) gets its own row with a `start_block`. A newly registered contract starts with `synced_to = start_block - 1`, so the scheduler sees it as lagging and backfills it with no extra command.
- **Cursors are block numbers.** `eth_getLogs` takes block ranges, so backfill and forward sync are the same code path with different range sizes. nuanze needs separate catch-up bands because its feed is a descending paginated API. We don't.
- **We index only up to the `finalized` block.** This removes reorg handling entirely. Measured lag behind head on 2026-12-04: Ethereum about 78 blocks (~16 min), Arbitrum about 3,800 blocks (~16 min), Monad about 3 blocks (~1 s). The product refreshes hourly, so this lag is free.

Beyond nuanze, these are improvements we build in from the start:

- **Ingest and transform are separate.** Raw decoded logs and state samples are the source of truth. Everything shown in the UI (`derive`, the flow graph) is a pure recomputation over them. That makes a bug fix a re-derive, not a re-index.
- **Backfill gets its own worker and budget.** A backfill runs in its own async lane with its own rate budget, so adding 20 vaults never delays the hourly forward cycle. nuanze runs the first cycles sequentially in one scheduler.
- **The RPC pool knows what each endpoint can do.** Each endpoint declares `archive: bool` and `maxLogRange`, which are probed at startup and re-probed hourly. Calls carry per-endpoint rate limits and back off on 429. Requests are routed by role: a logs request goes to a wide-range endpoint and an `eth_call` at an old block goes to an archive endpoint. This is a must with public RPCs.
- **We defend against silently empty results.** Some public RPCs return `[]` instead of an error. Every chunk that returns 0 logs for a source with known activity in that range (from the supply reconciliation) is re-queried on a second endpoint before the cursor moves. Sampled chunks are cross-checked between endpoints too.
- **Event decoding comes from one typed ABI registry** (viem `parseAbi` in `packages/chains`), with a `decoder` per role. A pipeline never hand-parses topics.
- **Status is a first-class thing.** A `/status` endpoint plus `indexer status` show, per source: synced_to, lag, backfill % complete, the last reconciliation result and the last error. The web shows a "data complete since …" note per vault.

## 2. Registry

`packages/registry` is typed TypeScript, reviewed in PRs. This is consistent with the "self-curated" decision.

```
Product      (slug, provider: midas | accountable, name, category, …manual pathway fields live in DB with source + verified_at)
Deployment   (product, chain_id, start_block?)            // one product can live on several chains
Contract     (deployment, role, address, start_block?)
  roles: midas.token | midas.feed | midas.deposit_vault | midas.redemption_vault
         accountable.shares | accountable.loan
```

Midas addresses are pulled from `midas-apps/contracts` `config/constants/addresses.ts` (Ethereum, Arbitrum and Monad are all present). A script regenerates the registry file, and a human reviews the diff.

Accountable addresses (`loan_address` and `shares_address`) come from their API. A sync script proposes new vaults for review. Nothing is auto-added.

When `start_block` is missing, the `registry:resolve` CLI finds the deployment block with a binary search on `eth_getCode` and writes it back.

## 3. Pipelines

| Pipeline          | Kind                                 | Source                                                                               | Writes                                                                                       | Backfillable                             |
| ----------------- | ------------------------------------ | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- | ---------------------------------------- |
| `evm-logs`        | per-contract cursor                  | `eth_getLogs`                                                                        | `raw_logs` (decoded, typed per event)                                                        | yes, from `start_block`                  |
| `evm-state`       | per-contract hourly samples          | multicall at the block closest to each UTC hour                                      | `state_samples` (totalSupply, convertToAssets(1 unit), etc.)                                 | yes, needs **archive** RPC               |
| `accountable-api` | forward only, hourly                 | `GET /api/loan`, one request per run (it 503s on bursts)                             | `api_snapshots` (raw JSON payload + fetched_at) and a normalized `accountable_metrics` table | **no**, history starts the day we deploy |
| `defillama`       | forward only, daily                  | yields + protocol endpoints                                                          | `xcheck_snapshots`                                                                           | no                                       |
| `asset-flows`     | per-contract cursor (topic-filtered) | `getLogs` on the **underlying asset** (`Transfer` with `from` or `to` ∈ tracked set) | `asset_transfers`                                                                            | yes                                      |
| `flow-graph`      | recompute                            | SQL over `asset_transfers` + share `Transfer`s + labels                              | `flow_edges` (per day)                                                                       | yes                                      |
| `derive`          | recompute                            | SQL over the raw tables                                                              | `vault_hourly` (TVL, NAV, flows in/out, holders), `vault_daily`                              | yes, re-runnable for any range           |

### Events per provider

Midas (event names from `midas-apps/contracts`):

- token: `Transfer`. Gives supply, holders, concentration, mints and burns.
- feed: `AnswerUpdated`. Gives the NAV history directly from events, with no archive needed.
- deposit vault: `DepositInstant`, `DepositRequest`, `ApproveRequest`, `RejectRequest` and the `*WithCustomRecipient` variants.
- redemption vault: `RedeemInstant`, `RedeemRequest`, `ApproveRequest`, `RejectRequest` and the custom-recipient variants.
- config events (`SetMinAmount`, `SetInstantFee`, `SetInstantDailyLimit`, `SetMinMTokenAmountForFirstDeposit`, `SetGreenlistEnable`, `SetVariationTolerance`). These give on-chain, timestamped values for pathway fields such as min ticket, instant redemption fee and daily limit. The source is the tx hash.

Accountable: all 5 implementations (`OPEN_TERM`, `COLLATERAL_FIXED_TERM`, `YIELD_STRATEGY_V1_1`, `EARLY_EXIT`, `LOOPING`) were probed on Monad on 2026-12-04. Each `shares_address` answers `asset()`, `totalSupply()`, `convertToAssets()`, `decimals()` and `share()` (which returns itself), so they follow ERC-4626/7540.

- Share token `Transfer`, plus 4626/7540 `Deposit`, `Withdraw`, `DepositRequest` and `RedeemRequest`. The exact signatures are confirmed per implementation from verified source before coding.
- Price comes from `convertToAssets(10^decimals)` sampled hourly by `evm-state`. That needs archive RPC.
- **TVL = totalSupply × share price.** Do not use `totalAssets()`, which returned 31 (dust) on a yield-strategy vault because the assets are deployed elsewhere.

Units confirmed from the API against chain data:

- `total_return_all` is a **percent**: 1.015 means +1.015%, which matches the share price 1.01015.
- `performance_fee` is in units of 1e6: 100000 = 10%, 30000 = 3%.

## 3b. Accountable money trail (who put money in, who took it out, where it went)

Verified on 2026-12-04 on a Monad `OPEN_TERM` vault (shares `0x8d3F…c365`, about $107M, AUSD):

1. Depositor `0x0104…116a` sends AUSD to the shares contract in 35 transfers (about $99.9M). Shares are minted to the depositor, and the ERC-4626 `Deposit` event is in the same tx.
2. The shares contract forwards everything ($100.0M in 36 transfers) to a single address `0xb839…fc7c`, an EOA. This is the borrower or manager wallet. The loan contract itself never holds AUSD.
3. From that wallet: $85.2M is **burned** (AUSD to `0x0`, which means redeemed off-chain via the issuer), $12.5M goes to `0xaca3…9608`, $2.2M goes to `0xf332…2470`, and $0.1M goes back to the vault.
4. There are 0-value transfers from that wallet to `0xaca3…1608`, a look-alike of the real counterparty. That is **address poisoning** and gets filtered: drop 0-value transfers and flag look-alike addresses.

Model:

- **Tracked set (hop 0):** every vault `shares` and `loan` contract.
- **Hop 1, automatic:** every address that receives assets _from_ a tracked contract becomes a `destination` and is tracked too. Its outgoing asset `Transfer`s are indexed, so we see step 3.
- **Hop 2+ is curated, not automatic.** Following every wallet forever explodes. An analyst can promote an address to tracked (`label`, `kind` = borrower | custodian | exchange | bridge | burn/off-ramp | strategy) in the registry, and backfill runs for it automatically like for a vault.
- **Terminal kinds:** a mint or burn of the stablecoin (off-ramp), a known CEX deposit, a bridge, or an unlabeled address beyond the hop limit (shown as "untracked").
- **Depositors and withdrawals:** share `Transfer`s (mint = deposit, burn = withdrawal, holder→holder = secondary transfer) plus 4626/7540 `Deposit` and `Withdraw` events for the asset amounts.
- **Output:** `flow_edges(day, from, to, asset, amount_usd, tx_count, hop)` feeds a Sankey-style graph on the vault page (depositors → vault → borrower wallet → off-ramp, CEX or other), with time filters and tx links. Addresses are shown as labels when known and truncated otherwise. Listing depositor addresses is public chain data, but we show no personal data and no inferred identities beyond curated entity labels.
- **The same mechanism works for Midas.** The deposit vault forwards payment tokens to `tokensReceiver`, so the same graph applies.

## 4. Backfill and forward in one loop (per chain)

```
every cycle (per chain, default 60 s):
  head = finalized block
  for each source, lag = head - synced_to
  caught-up sources (lag <= forward window):
      one getLogs over all their addresses, range (min synced_to + 1) .. head
  lagging sources (new vaults, or ones that fell behind):
      getLogs in adaptive chunks (halve on "range too large" or "too many results",
      grow on success), up to a per-cycle budget so new vaults never starve forward sync
  per chunk, in one transaction: upsert logs on (chain_id, tx_hash, log_index),
      then set synced_to for those sources
  once a lagging source reaches the forward window, it joins the caught-up group
evm-state then samples hourly points for every hour <= synced_to that has no sample yet
derive then recomputes hours touched since its own watermark
```

Because each chunk writes its logs and its cursor in the same transaction, a crash can never skip a range. Re-running a range only rewrites identical rows.

**Adding a vault** means a registry PR, then deploy. The new row starts at `start_block - 1`, backfills under the budget, joins forward sync, and `derive` fills its history. **Re-indexing** one vault: `indexer backfill --contract <addr> [--from-block N]` resets that one cursor.

## 5. Correctness checks (`indexer verify`, and the watchdog every hour)

- **Supply reconciliation.** Σ mints − Σ burns from indexed `Transfer`s must equal on-chain `totalSupply()` at `synced_to`, for every token and share contract. A mismatch flags that source in the UI and in alerts. This is the check that proves backfill is complete.
- **Lag alerts.** A source more than 2 h behind finalized raises an alert.
- **Hour gaps.** Hours missing from `state_samples` or `vault_hourly` inside a source's synced range are reported.
- **Cross-check.** Our TVL is compared against Accountable `tvl_in_usd` and DefiLlama. Differences over 5% are flagged for review and never auto-corrected.

## 6. RPC: public endpoints only for now (measured 2026-12-04)

The pool picks endpoints by role. Measured capabilities:

| Chain    | Historical logs                                                                                         | Archive `eth_call` / `getCode`                                | Do not use                                                                                                                                                |
| -------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ethereum | `gateway.tenderly.co/public/mainnet` (100k blocks), `rpc.mevblocker.io` (10k), `rpc.flashbots.net` (2k) | Tenderly, MEV Blocker                                         | publicnode (old logs and state need a token), drpc (100-block cap + daily 429), 1rpc (50 blocks, partial history), llamarpc and ankr (down or need a key) |
| Arbitrum | `arb1.arbitrum.io/rpc` (≥1M blocks), `arbitrum.gateway.tenderly.co` (100k)                              | Tenderly                                                      | publicnode (token), blastapi                                                                                                                              |
| Monad    | `rpc2.monad.xyz` (≤5–10k blocks)                                                                        | `rpc.monad.xyz`, `rpc1`, `rpc2`, `rpc-mainnet.monadinfra.com` | the other Monad endpoints cap `getLogs` at about 100 blocks. Tenderly Monad has no old state.                                                             |

A test against **recent** blocks is misleading: publicnode passes it and only refuses older ranges. Every endpoint above was checked against a range with known logs (contract deployment blocks). Contract start blocks are resolved with Blockscout first (Ethereum) and then a binary search on archive `getCode`.

Consequences:

- Share prices come from **events** wherever possible: Midas `AnswerUpdated`, and the assets/shares ratio inside every 4626 `Deposit` and `Withdraw`. Hourly `convertToAssets` sampling then only fills the gaps on chains with an archive endpoint (Ethereum and Monad).
- A backfill estimate for one Monad vault deployed at block 54.8M: 73M blocks ÷ 5k = about 15k calls per filter. At a polite 5 req/s that is about 50 min, and all tracked addresses share one call per range, so this is a one-off per new address set.
- Every endpoint is untrusted. The silent-empty defense (§1) plus supply reconciliation (§5) gate the cursor.
- Moving to a paid RPC or HyperSync later is a pool config change.

## 7. Backfillable vs forward-only, stated plainly

- **Full history from day one of each contract:** supply, holders, mints and burns, deposits and redemptions, Midas NAV (feed events), Accountable share price (from Deposit and Withdraw events, plus hourly archive samples on Ethereum and Monad), the money trail (depositors, vault, borrower wallet, off-ramp), TVL derived from these, and on-chain config changes.
- **History only from our first deploy:** everything that exists only in the Accountable API (APY 7d/30d/net as they compute it, capacity, utilization, LTV, permission level, verification level), DefiLlama cross-check values and Verified data. We store the raw hourly payload from day one, so nothing we receive is ever lost. We can also recompute APY ourselves from the share-price history, which is backfillable.
- Still to check: whether the Accountable frontend calls a history endpoint (charts on vault pages). If it does, it becomes a one-time import.
