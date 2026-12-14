# Bearing

## UI rules

- Every screen and component is responsive: phone (390px), iPad portrait (820px), iPad landscape (1180px) and desktop (1440px). Nothing ships desktop-only.
  - Nothing scrolls sideways: not the page, not a table. Tables fit their card by dropping less important columns with container queries and folding their facts into the name cell (see `docs/DESIGN.md`, Tables; reference `components/vault-table.tsx`). Check with `bun apps/web/scripts/table-check.mjs <paths…>`.
  - Fixed grid templates collapse to one or two columns below `lg`. Card padding steps down on phones (`p-4 sm:p-5 lg:p-7`).
  - Nav collapses into the menu sheet below `xl` (1280px).
  - Touch targets are at least 44px on mobile. Inputs are 16px below `md` (no iOS zoom). Anything that opens on hover also opens on tap.
  - Before calling a screen done, check it at 390, 820, 1180 and 1440. Run `bun apps/web/scripts/responsive-check.mjs <paths…>` to check for overflow and `bun apps/web/scripts/shot.mjs <width> <path> <out.png>` for screenshots. Both use the dev server on :3301. Headless Chrome's `--window-size` can't go below 500px, so don't use it for phone checks.
- Sentence case. No uppercase or letter-spaced labels.
- Facts, source and as-of only: no ratings, scores or verdicts.

## Content rules

- Every figure block shows its source and as-of next to it. A stale source says so where the number is, not only in the sidebar status widget.
- No detail page is a dead end: vaults, markets, equities, stocks and providers link to related vaults, markets, providers or addresses. Contract addresses link to `/address/<addr>`.
- One value per metric per page: the headline, the sentence and the stat derive from the same number.
- No placeholders ("Soon", "Not read yet" beyond the budget in the audit config). Empty states say which window was recorded.
- Run `bun run --cwd apps/web audit:site` (dev server on :3000, or `BASE=https://bearinginsider.com`) before calling work done and before deploy. It must exit 0. A push to `main` deploys (`.github/workflows/deploy.yml`), so run it before pushing. Config (patterns, budgets) is at the top of `apps/web/scripts/site-audit.mjs`.

## Visibility switches

- `API_PUBLIC` (on) and `METHODOLOGY_PUBLIC` (off) in `apps/web/src/lib/site.ts`. While a switch is off, its pages and endpoints answer 404 and nothing links to them.
