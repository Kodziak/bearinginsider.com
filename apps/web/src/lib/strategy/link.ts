/** Start of the part of a share link that holds the plan, after the "#". */
export const PLAN_LINK = 'plan=';
/** Where the boot script (saved-lists-boot.tsx) leaves that part for the page. */
export const PLAN_GLOBAL = '__bearingPlan';
/**
 * Which plan is on the board, kept in the page's own history entry (history.state): not in the
 * address, so the address stays one static page and the plan's id never reaches a server or the
 * page cache. A reload keeps it, the back button undoes it. `from` marks an entry that was opened
 * from the list, so "All strategies" can go back instead of adding another entry.
 */
export const PLAN_VIEW = 'bearingPlan';
export const PLAN_FROM = 'bearingFrom';

/** The plan id in a history state, null for anything else. Pure, so the boot script can copy it. */
export const planOfState = (state: unknown): string | null => {
  if (typeof state !== 'object' || state === null) return null;
  const v = (state as Record<string, unknown>)[PLAN_VIEW];
  return typeof v === 'string' && /^[a-z0-9]{1,24}$/.test(v) ? v : null;
};
