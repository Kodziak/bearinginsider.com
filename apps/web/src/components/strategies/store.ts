'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { openCatalog, type Catalog } from '@/lib/strategy/catalog';
import {
  MAX_STRATEGIES,
  readSaved,
  STRATEGIES_KEY,
  writeSaved,
  type Saved,
} from '@/lib/strategy/codec';
import { newStrategy, uid } from '@/lib/strategy/edit';
import type { CatalogWire, Strategy } from '@/lib/strategy/model';
import { viewId } from './view';

/**
 * The strategies of this browser. One store for the page: every change is written to localStorage
 * at once, and kept in memory for undo until the page is left.
 */
const EMPTY: Saved = { list: [], open: null };
/** Changes of one field closer together than this are one step back. */
const SAME_STEP_MS = 1500;
const STEPS = 100;

let state: Saved | null = null;
let failed = false;
const listeners = new Set<() => void>();
const past = new Map<string, Strategy[]>();
const future = new Map<string, Strategy[]>();
let lastStep: { key: string; at: number } | null = null;

const read = (): Saved => {
  if (state) return state;
  try {
    state = readSaved(localStorage.getItem(STRATEGIES_KEY));
  } catch {
    state = EMPTY;
  }
  return state;
};

function write(next: Saved) {
  state = next;
  try {
    localStorage.setItem(STRATEGIES_KEY, writeSaved(next));
    failed = false;
  } catch {
    // Storage full or switched off: the plan stays on screen and the page says it is not saved.
    failed = true;
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  // Another tab changed the list: take it over, or the next change here would undo it.
  const other = (e: StorageEvent) => {
    if (e.key !== STRATEGIES_KEY) return;
    state = null;
    past.clear();
    future.clear();
    l();
  };
  window.addEventListener('storage', other);
  return () => {
    listeners.delete(l);
    window.removeEventListener('storage', other);
  };
}

const replace = (s: Strategy) => {
  const now = read();
  write({ ...now, list: now.list.map((x) => (x.id === s.id ? s : x)) });
};
const push = (m: Map<string, Strategy[]>, s: Strategy) =>
  m.set(s.id, [...(m.get(s.id) ?? []), s].slice(-STEPS));

/** The plan on the board: the one the page is showing (view.ts), which edits and undo act on. */
export const current = (): Strategy | null => {
  const id = viewId();
  return id ? (read().list.find((x) => x.id === id) ?? null) : null;
};

/** Applies a change to the open strategy. Changes with the same `step` in a row undo as one. */
export function change(fn: (s: Strategy) => Strategy, step?: string) {
  const s = current();
  if (!s) return;
  const next = fn(s);
  if (next === s) return;
  const at = Date.now();
  const same =
    step && lastStep && lastStep.key === `${s.id}:${step}` && at - lastStep.at < SAME_STEP_MS;
  if (!same) push(past, s);
  lastStep = step ? { key: `${s.id}:${step}`, at } : null;
  future.delete(s.id);
  replace({ ...next, updatedAt: at });
}

/** A change that is not the reader's own, such as noting today's prices: no step to undo. */
export function annotate(fn: (s: Strategy) => Strategy) {
  const s = current();
  if (!s) return;
  const next = fn(s);
  if (next !== s) replace(next);
}

function step(from: Map<string, Strategy[]>, to: Map<string, Strategy[]>) {
  const s = current();
  const list = s && from.get(s.id);
  const target = list?.at(-1);
  if (!s || !target) return;
  from.set(s.id, list!.slice(0, -1));
  push(to, s);
  lastStep = null;
  replace(target);
}
export const undo = () => step(past, future);
export const redo = () => step(future, past);

/** Remembers the plan last opened (the stored `open`); what is on screen follows view.ts. */
export function openStrategy(id: string) {
  write({ ...read(), open: id });
}
/** Another name for a plan of the list, which is not on the board. False when it is not there. */
export function rename(id: string, name: string): boolean {
  const now = read();
  const s = now.list.find((x) => x.id === id);
  const v = name.trim().slice(0, 80);
  if (!s || !v) return false;
  if (v !== s.name) replace({ ...s, name: v, updatedAt: Date.now() });
  return true;
}
/** Adds a strategy and opens it. False when the list is full. */
export function add(s: Strategy): boolean {
  const now = read();
  if (now.list.length >= MAX_STRATEGIES) return false;
  write({ list: [...now.list, s], open: s.id });
  return true;
}
/** "Strategy 3": the first number not taken. */
export function nextName(base = 'Strategy'): string {
  const taken = new Set(read().list.map((s) => s.name));
  for (let n = 1; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}
export const blank = () => newStrategy(nextName(), Date.now());

/** A copy under its own id, so the original is never written over. */
export function copyOf(s: Strategy, name: string): Strategy {
  const now = Date.now();
  return { ...s, id: uid(), name: name.slice(0, 80), createdAt: now, updatedAt: now };
}
export function removeStrategy(id: string) {
  const now = read();
  const list = now.list.filter((s) => s.id !== id);
  past.delete(id);
  future.delete(id);
  write({ list, open: now.open === id ? (list.at(-1)?.id ?? null) : now.open });
}

/** Null while the server renders and until the browser's own list is read. */
export function useSaved(): Saved | null {
  return useSyncExternalStore(subscribe, read, () => null);
}
export const useSaveFailed = () =>
  useSyncExternalStore(
    subscribe,
    () => failed,
    () => false,
  );
export const canUndo = (id: string) => (past.get(id)?.length ?? 0) > 0;
export const canRedo = (id: string) => (future.get(id)?.length ?? 0) > 0;

// --- catalog -----------------------------------------------------------------------------------

export type CatalogState =
  | { status: 'loading' }
  | { status: 'failed'; retry: () => void }
  | { status: 'ready'; cat: Catalog };

let loaded: Promise<Catalog> | null = null;
const loadCatalog = () => {
  loaded ??= fetch('/list-data/strategies').then(async (r) => {
    if (!r.ok) throw new Error(String(r.status));
    return openCatalog((await r.json()) as CatalogWire);
  });
  loaded.catch(() => (loaded = null));
  return loaded;
};

export function useCatalog(): CatalogState {
  const [tries, setTries] = useState(0);
  const [got, setGot] = useState<{ cat: Catalog | null; tries: number } | null>(null);
  useEffect(() => {
    let live = true;
    loadCatalog().then(
      (cat) => live && setGot({ cat, tries }),
      () => live && setGot({ cat: null, tries }),
    );
    return () => {
      live = false;
    };
  }, [tries]);
  if (got?.cat) return { status: 'ready', cat: got.cat };
  if (got && got.tries === tries) return { status: 'failed', retry: () => setTries(tries + 1) };
  return { status: 'loading' };
}
