# Bearing

## UI rules

- Every screen and component is responsive: phone (390px), iPad portrait (820px), iPad landscape (1180px) and desktop (1440px). Nothing ships desktop-only.
  - Nothing scrolls sideways: not the page, not a table. Tables fit their card by dropping less important columns with container queries and folding their facts into the name cell (see `docs/DESIGN.md`, Tables; reference `components/vault-table.tsx`). Check with `bun apps/web/scripts/table-check.mjs <paths…>`.
  - Fixed grid templates collapse to one or two columns below `lg`. Card padding steps down on phones (`p-4 sm:p-5 lg:p-7`).
  - Nav collapses into the menu sheet below `xl` (1280px).
  - Touch targets are at least 44px on mobile. Inputs are 16px below `md` (no iOS zoom). Anything that opens on hover also opens on tap.
  - Before calling a screen done, check it at 390, 820, 1180 and 1440. Run `bun apps/web/scripts/responsive-check.mjs <paths…>` to check for overflow and `bun apps/web/scripts/shot.mjs <width> <path> <out.png>` for screenshots. Both use the dev server on :3301. Headless Chrome's `--window-size` can't go below 500px, so don't use it for phone checks.
- Sentence case. No uppercase or letter-spaced labels.
- Facts only: no ratings, scores or verdicts.

## Content rules

- No source, as-of, block or freshness lines next to figures, and no stale warnings in the page: read time and source state live only in the data-status widget in the bottom corner. Where each figure comes from is on the methodology page and in a detail page's "Verify the data" section. The site audit fails on status text in a page (`status-text`).
- No detail page is a dead end: vaults, markets, equities, stocks and providers link to related vaults, markets, providers or addresses. Contract addresses link to `/address/<addr>`.
- Pages don't explain how their figures are sourced or defined: that is on `/methodology`, and the page links to its section in one line (`components/method-link.tsx`). The site audit fails on a definitions block (`definitions-block`).
- One value per metric per page: the headline, the sentence and the stat derive from the same number.
- No placeholders ("Soon", "Not read yet" beyond the budget in the audit config). Empty states say which window was recorded.
- Run `bun run --cwd apps/web audit:site` (dev server on :3000, or `BASE=https://bearinginsider.com`) before calling work done and before deploy. It must exit 0. A push to `main` deploys (`.github/workflows/deploy.yml`), so run it before pushing. Config (patterns, budgets) is at the top of `apps/web/scripts/site-audit.mjs`.

## Data sources

- On-chain first: every figure that can be read on-chain is read on-chain (state, share price, totals, caps, fees, USD prices from Chainlink or the market's own oracle). A provider API stays only where there is no chain path (off-chain NAV, catalogs, rewards, SOFR and T-bills, chains we have no RPC for), and the pipeline says which fields still come from it.
- Moving a figure from an API to the chain: run both side by side and compare first, backfill history with archive reads before the source flips, then update `LICENCE` and the FieldRules, contract tests, the API changelog, methodology and its version, and the data-status label in the same change.

## Adding a provider

A provider is done when every place that describes providers knows it, in the same change that adds it. `apps/web/src/lib/provider-coverage.test.ts` fails while the first five are missing.

- Change log: a diff in `packages/core/src/snapshot-diff.ts` with tests, its source in `SNAPSHOT_DIFF_SOURCES` and `SNAPSHOT_SOURCE_OF_PREFIX` (`apps/web/src/lib/events.ts`), what it watches in `PROVIDER_EVENT_COVERAGE`. A new event source also goes into `EVENT_SOURCE_IDS`.
- Incidents: search for depegs, exploits, pauses, defaults, withdrawal limits and regulator action; add entries with fetched sources to `packages/core/src/curated-incidents.ts`, add the provider to existing incidents that reached it, and set its day in `INCIDENT_REVIEWS`, also when nothing was found.
- Audits: `PROVIDER_AUDITS` in `packages/registry/src/audits.ts`. No report found: an entry with no reports and a note saying where we looked.
- Launch dates: a stated date in `launchDate()` (`changes-launch.ts`), or the deployment block in `packages/core/src/deployments.ts`.
- Name, order and card: `PROVIDERS`, `PROVIDER_ORDER`, `PROVIDER_NAME`, logo.
- Contract checks: the share token in `buildTargets` (`apps/indexer/src/pipelines/contract-facts.ts`) when it is on a chain we read.
- Compare page (`Fees`), its methodology section (`app/(app)/methodology/sections/`), wallet view, routes by asset, terms (exit, access), licence source, methodology changelog, and every text that lists providers (`grep` for the last one added).
- Rebuild the indexer on the VPS when core or the pipelines changed.

## Visibility switches

- `API_PUBLIC` (on) and `METHODOLOGY_PUBLIC` (on) in `apps/web/src/lib/site.ts`. While a switch is off, its pages and endpoints answer 404 and nothing links to them.

## Working with agents

Spend as few tokens as the work allows. Before starting, size the work and pick who does it:

- A few tool calls, or one file you already know: do it yourself, no agent.
- Mechanical edits across many files (removing text, renaming, moving a prop, updating copy to a rule): Haiku or Sonnet agents, split by directory so they don't touch the same file. Give each the exact rule, the files, and what to keep.
- Feature work in known patterns (a provider, a page, a pipeline): Sonnet agents, one per independent part.
- Design decisions, tricky bugs, money or data correctness, reviewing agent output: Opus, yourself or one agent.
- Run agents in parallel only when their parts are independent. Don't spawn an agent to check something you can read in one call, and don't redo work an agent already did. Read their diff, not their full report, and run the checks (`bun run verify`, the site audit) once at the end.
