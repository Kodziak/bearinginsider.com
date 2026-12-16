# Bearing design system: graphite and pine

The interface is greys. Pine is the only accent, and it always means something. Facts only: no ratings, scores or verdicts; read times and source state live in the data-status widget, not next to figures. The rules in `CLAUDE.md` (responsive at 390/820/1180/1440, sentence case, no uppercase or letter-spaced labels) apply to everything below.

The current screens are in `institutional.pen`, page "App" (imported from the live site on Dec 16, 2026, long tables cut to 12 rows). Social post templates and banners are on page "Social templates".

## Chrome

- **App pages:** graphite chrome (`bg-chrome`) around a light canvas (`bg-canvas`).
  - From 1280px (`xl`): a 240px sidebar holding the logo and nav, and a top bar holding search.
  - Below `xl`: the top bar holds the menu button, logo and search.
  - The page sits on a sheet with rounded top corners: 24px, and 32px top-left only from `xl`.
  - Code: `components/shell/app-shell.tsx`.
- **Landing page (`/`):** a graphite hero band with its own top nav, then a white sheet with 36px top corners.
- **Logo:** the swirl, seven compass needles around a ring with each turned 35° from its spoke, plus the wordmark "BearingInsider" ("Insider" in grey, no space). `components/shell/logo.tsx`; the paths are in `lib/brand-mark.ts`, shared with the social cards and the icons. Graphite or paper only, never pine.
  - Icons of 48px and under use the five-needle version. After changing the mark run `bun apps/web/scripts/gen-icons.mjs`.

## Strategy board (`/strategies`)

- **Two screens:** with saved plans, `/strategies` opens on the list (`components/strategies/list.tsx`): one row per plan with name, what it starts with, steps, last changed, net APY, earned in 365 days and nearest liquidation, all from `run()` via `figures.ts`. Without plans it is the first-visit page. Ticking two to four rows sets them side by side (`compare.tsx`, `CompareTable`): a table from two plans up; three or four fall back to one block per figure where the card is under 720px. No column is marked as better. Actions per plan sit behind "More" (rename, duplicate, copy link, delete in two steps); "Open" is the name, and a button from 860px card width.
- **Which plan is open** lives in `history.state` (`PLAN_VIEW`, `lib/strategy/link.ts`, `view.ts`), not in the address: the page stays one static URL, the plan id never reaches a server or the page cache, Back returns to the list, a reload stays in the plan. Following the Strategies link while in a plan shows the list. A shared link (`#plan=`) is copied in and opens on the board with the list under it.
- **First paint:** `saved-lists-boot.tsx` marks `<html data-plan="saved|list|link">` (none = first visit) and sets `--plan-boxes` or `--plan-rows`; `globals.css` shows the matching placeholder. List rows have one fixed height per card width (`--plan-row-h`: 152, 124 from 560px, 80 from 860px); the placeholder draws 50 rows and gives those past `--plan-rows` no height. Real and placeholder share `list-shell.tsx`.
- One plan, two layouts: a board from `md` up (`components/strategies/board.tsx`, React Flow, loaded only there) and a stacked list on phones (`stack.tsx`). Both draw `BoxBody` and open the same `Inspector`.
- Boxes are 264 × 150, `rounded-2xl`, white on the wash. Chosen: ink border. Draft (no money reaches it): dashed border. A solid arrow moves money, a dashed one puts up collateral.
- Connection dots are 12px inside a 44px grab area. Arrow labels open an editor in place.
- Every figure comes from `lib/strategy/engine.ts` (`run`); components never compute a yield of their own.
- Other rates, same engine: `lib/strategy/past.ts` swaps the rates (stored ones, or those of the day a step was added) and runs the plan again. Stored rates come from `/list-data/strategies/past`, which is asked for places only, never amounts (the privacy page says so).

## Tokens (Tailwind classes from `app/globals.css`)

| Role                              | Token                                           | Value                       |
| --------------------------------- | ----------------------------------------------- | --------------------------- |
| Canvas behind cards               | `canvas`                                        | #f1f1f2                     |
| Card                              | `surface`                                       | #ffffff                     |
| Quiet panel or tile inside a card | `tile`                                          | #f3f3f4                     |
| Table head and row hover          | `wash`                                          | #f7f7f8                     |
| Text                              | `ink` / `muted` / `faint`                       | #141517 / #6e7278 / #8a8e94 |
| Hairline                          | `rule`                                          | #e7e8ea                     |
| Stronger hairline, hover border   | `s3`                                            | #d3d5d8                     |
| Graphite surface                  | `chrome`, `chrome-2`                            | #141517, #1d1f22            |
| On graphite                       | `chrome-rule` / `chrome-muted` / `chrome-faint` | white at 10% / 65% / 45%    |
| Accent on light                   | `accent`, `accent-soft`, `accent-deep`          | #0f6e56, #e3f1ec, #0b4f3e   |
| Accent on graphite                | `accent-bright`                                 | #43b993                     |
| Rise                              | `up` (same as accent)                           |                             |
| Fall or red flag                  | `down`                                          | #b23a34                     |
| Incentives and points             | `gold`                                          |                             |
| Unverified or old                 | `stale`                                         |                             |

Never hardcode hex in components. Chart series come from `lib/palette.ts`, a graphite ramp plus brass and slate, with no pine.

## Where pine goes, and nowhere else

- Above the 3M T-bill: spreads like "+3.14 pp", the part of the yield scale above the benchmark, and dots for categories or products above it.
- Rises: positive deltas and positive flows. Falls use `down`.
- The current product's own line or series, e.g. the NAV line on a vault page.
- The active place: active nav icon, active tab underline. Focus rings stay neutral (grey or white), never pine.
- Links in running text may be ink with an underline on hover. Pine links only for "view all" style actions inside cards.
- **Never** a button fill, a card background, a big decorative area, or a category colour.

## Type

- **UI: Inter Tight (`font-sans`).** Weights 400 and 500, and 600 only for the wordmark. Headings use 500, not bold.
- **Headings:** Keep the entire phrase in Inter Tight 500, including the footer and social cards.
- **Numbers: IBM Plex Mono (`font-mono`)** in tables, rows, chips, axis labels and inline facts.
- **Headline KPIs:** Inter Tight 500 at 28–40px with `tabular-nums`, not mono.
- **Notes, footnotes, source lines and page subtitles run the full width of their card.** No `max-w-[..ch]` or `max-w-[..px]` on them; only long-form reading pages (legal, docs, methodology) keep a measure. `lib/full-width-notes.test.ts` enforces it.

**Scale**

| Element    | Size                                                        |
| ---------- | ----------------------------------------------------------- |
| Page title | 30 / 36 / 42px (phone / tablet / desktop), tracking -0.03em |
| Card title | 17px, weight 500                                            |
| Body       | 14–16px                                                     |
| Meta       | 12–13px                                                     |

## Shape and depth

- **Cards:** `rounded-[20px] border border-rule bg-surface`, no shadow. Use `Card` from `components/ui.tsx`.
- **Inner tiles:** `rounded-2xl bg-tile`, no border.
- **Buttons, chips, pills, segmented toggles, search and avatars** are fully round (`rounded-full`).
  - Primary button: `BUTTON_PRIMARY` (ink).
  - Secondary button: `BUTTON_SECONDARY` (white with a hairline border). Both are exported from `components/page-header.tsx`.
- **Segmented toggle:** `rounded-full bg-tile p-1`. The active segment is `bg-surface` plus a hairline.
- **Shadows** only on floating layers: menus, popovers, dialogs and the compare tray.
- **Card padding:** `p-4 sm:p-5 lg:p-7`. Gaps between cards are 24px (`gap-6`).

## Tables

- **Header row:** `bg-wash text-muted text-[13px]`, with hairline rows.
- **Hover:** `hover:bg-wash`. A sticky name column uses the same background as its row, in both normal and hover states.
- **Numbers:** right-aligned mono.
- **Product name:** 14–15px ink, with "provider · curator" on a muted line below it.
- **No sideways scroll, ever.** A table fits its card at every width. The scroll wrapper is replaced by `@container`, the table has no `min-w-[…]`, and columns drop by the card's own width with container queries (`hidden @min-[900px]:table-cell`), least important first. What a dropped column held moves into the name cell's muted line or under the main number (e.g. TVL under Net APY on phones), so the fact stays on screen. Long unbreakable names get `wrap-anywhere`. Reference: `components/vault-table.tsx`. Check with `bun apps/web/scripts/table-check.mjs <paths…>` (fails if any table is wider than its box at 360–1680px).

## Signature: the yield scale

A 0–12% ruler (it extends when a median is above 12%) with ticks every 0.5% and labels every 2%. It has:

- a dashed vertical line at the 3M T-bill;
- one pin per category. A pin has a stem and a dot, plus a three-line label: name (muted), median net APY (mono), and spread to the T-bill in pp. The spread is pine when above the T-bill and muted when below.

The axis right of the T-bill is pine at 2px. Labels sit beside their stem, left or right, chosen so they don't collide. The scale is dark on the landing band and light inside app cards. Everything comes from live data.

## Motion

Motion is feedback, not decoration. Tokens and shared classes are in `app/globals.css`.

- **Easing:** `ease-enter` (things appearing), `ease-move` (things already on screen moving), `ease-exit` (leaving). Tailwind classes: `ease-enter`, `ease-move`, `ease-exit`.
- **Durations:** hover, colour and press 150ms; popovers and menus 160ms in, 120ms out; sheets 260ms in, 180ms out; sliding indicators 200ms. Nothing in the app over 300ms.
- **Only `transform` and `opacity`.** Never `transition: all`. Name the properties. Tailwind v4 moves and scales with the separate `translate` and `scale` properties, so an arbitrary list says `transition-[color,translate,scale]`, not `transform` (`transition-transform` already covers all three).
- **Landing exceptions:** the hero sweep animates a text-clipped background and the sparkline animates `stroke-dashoffset`. Both run once, on the landing only.
- **Press:** `active:scale-[0.96] transition-transform` on buttons, chips, pills and toggles. Table rows only change background.
- **Hover** never moves layout. Clickable cards darken their border (`hover:border-s3`); nothing lifts or grows. "View all" arrows nudge 2px.
- **Overlays:** native `<dialog>` with `motion-sheet` (mobile menu) or `motion-pop` (command palette, closes instantly). Anchored popovers use `motion-popover` with `data-open` and `--origin` set to the trigger side.
- **Sliding indicators** (segmented toggles, tabs) use Motion's `layoutId` in a small client component, gated by `useReducedMotion()`. `layoutId` needs `<LazyMotion features={domMax}>`; `domAnimation` silently skips layout animations.
- **Never animated:** keyboard navigation, the command palette results, sorting, filtering, page changes, chart draw-in inside the app, counting numbers up in the app, anything on scroll.
- **Landing only, once on load:** the "with its" sweep in the hero, rolling digits on headline numbers (`RollNumber`), the yield scale draw-in (`YieldScale animate`) and the featured sparkline draw. The real value is always in the HTML; the animation only reveals it. The 0–9 digit strip is CSS generated content, so DOM text, copy and find-in-page see only the real number. Blocks below the fold sit in `PlayInView`, which holds them until they scroll into view.
- **Cursor:** everything clickable shows the pointer. A global base rule in `globals.css` covers links, buttons, roles, summaries, selects and labels wrapping inputs; a clickable `div` or `span` needs `cursor-pointer` itself.
- **Live dot** in the footer pulses only while data is fresh.
- **`prefers-reduced-motion: reduce`** turns every animation and transition off, fades included (global rule in `globals.css`).

## Loading

- Static parts (titles, labels, section headings) render immediately; only data streams.
- Every Suspense fallback is a skeleton shaped like the content (`components/skeleton.tsx`: `Bone`, `TextBone`, `TableBone`, `LoadingCard`) and takes the same box at 390, 820, 1180 and 1440, so nothing moves when data arrives. No empty white cards with guessed heights.
- The footer never sits in the first viewport while a page loads.
- Skeletons pulse quietly (`.skeleton`, `.skeleton-dark` on graphite) and stop with reduced motion. They carry `role="status"` and `aria-busy`.
- Check with `bun apps/web/scripts/cls-check.mjs <paths…>`: throttled networks from slow 3G to 5G at four widths, with the elements that moved. Target CLS ≤ 0.02.

## Don't

- No source or as-of line beside a figure, and no stale warning in the page: the data-status widget in the bottom corner carries freshness; sources are on the methodology page and in "Verify the data".
- No dead-end detail pages: link to related vaults, markets, providers and addresses.
- One value per metric per page; headline, sentence and stat share one number.
- No placeholders ("Soon"). Empty states state the recorded window.
- `bun run --cwd apps/web audit:site` enforces these (plus uppercase and letter-spaced classes).
- No gradient fills on cards, no glows, no glass, no emoji, no icon in front of every label.
- No illustrative numbers. If a figure isn't in the data, the element isn't shown.
- No new colours.
- No bold headings.
- No uppercase labels.
- No `transition: all`. Press feedback is `active:scale-[0.96]`.
