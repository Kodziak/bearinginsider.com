'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { pastKeys, type Past } from '@/lib/strategy/past';
import type { Result } from '@/lib/strategy/engine';

/** Series already read in this visit; null when we hold none. Moving or resizing a step asks for nothing new. */
let held: ReadonlyMap<string, Past[string] | null> = new Map();
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
function keep(keys: string[], past: Past) {
  held = new Map([...held, ...keys.map((k) => [k, past[k] ?? null] as const)]);
  listeners.forEach((l) => l());
}

export type PastState =
  { status: 'loading' } | { status: 'failed'; retry: () => void } | { status: 'ready'; past: Past };

/** Stored rates of the places in the plan, fetched a moment after the plan stops changing. */
export function usePast(r: Result): PastState {
  const keys = useMemo(() => pastKeys(r), [r]);
  const id = keys.join('\n');
  const [failed, setFailed] = useState<string | null>(null);
  const have = useSyncExternalStore(
    subscribe,
    () => held,
    () => held,
  );
  useEffect(() => {
    const missing = id.split('\n').filter((k) => k && !held.has(k));
    if (!missing.length || failed === id) return;
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const q = new URLSearchParams(missing.map((k) => ['k', k]));
        const res = await fetch(`/list-data/strategies/past?${q}`, { signal: stop.signal });
        if (!res.ok) throw new Error(String(res.status));
        const past = (await res.json()) as Past;
        keep(missing, past);
      } catch {
        if (!stop.signal.aborted) setFailed(id);
      }
    }, 400);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [id, failed]);
  if (keys.every((k) => have.has(k)))
    return {
      status: 'ready',
      past: Object.fromEntries(keys.flatMap((k) => (have.get(k) ? [[k, have.get(k)!]] : []))),
    };
  return failed === id ? { status: 'failed', retry: () => setFailed(null) } : { status: 'loading' };
}
