// Shared by the deck (a client component) and its server-rendered skeleton; no imports, so the
// client bundle pulls in nothing server-only.

/**
 * How the deck is picked (featuredDeck in lib/overview.ts), stated under it so it does not read as
 * advice. Shared with the skeleton so both rows wrap to the same height.
 */
export const DECK_RULE =
  'Largest product in each category with a 30-day APY above the T-bill and $100K TVL. A selection rule, not a recommendation.';

/** The caption row under the deck: the rule, and room on the right for the pager. */
export const DECK_ROW = 'mt-4 flex min-h-6 items-start justify-between gap-4';
export const DECK_RULE_CLASS = 'min-w-0 py-[3px] text-[12px] leading-[18px] text-chrome-faint';
