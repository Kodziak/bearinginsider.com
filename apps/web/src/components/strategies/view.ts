'use client';

import { useSyncExternalStore } from 'react';
import { PLAN_FROM, PLAN_VIEW, planOfState } from '@/lib/strategy/link';

/**
 * Which screen of /strategies is showing: the list (null) or one plan. It lives in the history
 * entry, see PLAN_VIEW in lib/strategy/link.ts.
 */
const CHANGED = 'bearing:plan-view';

/** The plan on screen right now, read from the browser: the store edits whatever this names. */
export const viewId = (): string | null =>
  typeof history === 'undefined' ? null : planOfState(history.state);

const emit = () => window.dispatchEvent(new Event(CHANGED));

/**
 * Next replaces the entry's state when the Strategies link is followed on this very page, which
 * drops the plan: the screen must follow, and show the list. Next's own calls do not fire an event,
 * so the two history calls tell us once they have run.
 */
let watched = false;
function watchHistory() {
  if (watched) return;
  watched = true;
  for (const m of ['pushState', 'replaceState'] as const) {
    const original = history[m].bind(history);
    history[m] = (...a: Parameters<History['pushState']>) => {
      original(...a);
      // Next calls these while React commits, when no component may be updated: tell them after it.
      queueMicrotask(emit);
    };
  }
}

function subscribe(l: () => void) {
  watchHistory();
  window.addEventListener('popstate', l);
  window.addEventListener(CHANGED, l);
  return () => {
    window.removeEventListener('popstate', l);
    window.removeEventListener(CHANGED, l);
  };
}

export const useViewId = (): string | null => useSyncExternalStore(subscribe, viewId, () => null);

/**
 * Shows a plan. 'push' adds a history entry on top of the list, so Back returns to it; 'replace'
 * swaps what is on screen without one (another plan from the menu, a copy, a shared link).
 */
export function openPlan(id: string, how: 'push' | 'replace' = 'push') {
  const base = { ...(history.state as object | null), [PLAN_VIEW]: id };
  if (how === 'push') history.pushState({ ...base, [PLAN_FROM]: true }, '');
  else history.replaceState(base, '');
  emit();
}

/** Back to the list: one step back when the plan was opened from it, else the list replaces it. */
export function toList() {
  const s = (history.state ?? {}) as Record<string, unknown>;
  if (s[PLAN_FROM] === true) {
    history.back();
    return;
  }
  const { [PLAN_VIEW]: _id, [PLAN_FROM]: _from, ...rest } = s;
  history.replaceState(rest, '');
  emit();
}

/** The entry under a shared link's plan is the list, so Back leaves the copy for it. */
export function openCopy(id: string) {
  const s = (history.state ?? {}) as Record<string, unknown>;
  const { [PLAN_VIEW]: _id, [PLAN_FROM]: _from, ...rest } = s;
  history.replaceState(rest, '');
  openPlan(id, 'push');
}
