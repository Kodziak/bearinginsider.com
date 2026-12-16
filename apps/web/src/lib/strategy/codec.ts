/**
 * Strategies as text: in this browser's storage and in a share link. The link keeps the plan after
 * the "#", which browsers never send, so it reaches no server. Written by hand because zod stays
 * out of the browser (client-bundle.test.ts). Anything malformed is dropped, never guessed.
 */
import { orderOf } from './engine';
import { PLAN_LINK as LINK } from './link';
import {
  MAX_ARROWS,
  MAX_BOXES,
  MAX_REPEATS,
  type Arrow,
  type Box,
  type BoxKind,
  type Seen,
  type Strategy,
} from './model';

export const STRATEGIES_KEY = 'bearing:strategies';
export const MAX_STRATEGIES = 50;
const VERSION = 1;

export interface Saved {
  list: Strategy[];
  open: string | null;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.length > 0 && v.length <= max ? v : null;
const num = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null;
/** -99% to 1,000%: wide enough for a typed rate, narrow enough that a year of growth is a number. */
const rate = (v: unknown) => num(v, -0.99, 10);
const ID = /^[a-z0-9]{1,24}$/;
const id = (v: unknown) => (typeof v === 'string' && ID.test(v) ? v : null);

function readSeen(v: unknown): Seen | null {
  if (!isObj(v)) return null;
  const at = num(v.at, 0, 1e14);
  if (at === null) return null;
  const b = rate(v.borrowApy);
  return { apy: rate(v.apy), at, ...(b === null ? {} : { borrowApy: b }) };
}

const KINDS: BoxKind[] = ['start', 'deposit', 'borrow', 'loop', 'convert', 'hold'];

function readBox(v: unknown): Box | null {
  if (!isObj(v)) return null;
  const kind = KINDS.find((k) => k === v.kind);
  const key = id(v.id);
  const x = num(v.x, -1e6, 1e6);
  const y = num(v.y, -1e6, 1e6);
  if (!kind || !key || x === null || y === null) return null;
  const base = { id: key, x, y, label: str(v.label, 160) ?? '' };
  switch (kind) {
    case 'hold':
      return { ...base, kind };
    case 'start': {
      const token = str(v.token, 160);
      const amount = num(v.amount, 0, 1e15);
      return token && amount !== null ? { ...base, kind, token, amount } : null;
    }
    case 'convert': {
      const token = str(v.token, 160);
      return token ? { ...base, kind, token, cost: num(v.cost, 0, 1) ?? 0 } : null;
    }
    case 'deposit': {
      const place = str(v.place, 240);
      return place ? { ...base, kind, place, apy: rate(v.apy), seen: readSeen(v.seen) } : null;
    }
    case 'borrow': {
      const pair = str(v.pair, 240);
      const ltv = num(v.ltv, 0, 1);
      return pair && ltv !== null
        ? { ...base, kind, pair, ltv, borrowApy: rate(v.borrowApy), seen: readSeen(v.seen) }
        : null;
    }
    case 'loop': {
      const loop = str(v.loop, 240);
      const ltv = num(v.ltv, 0, 1);
      const repeats = num(v.repeats, 1, MAX_REPEATS);
      return loop && ltv !== null && repeats !== null
        ? {
            ...base,
            kind,
            loop,
            ltv,
            repeats: Math.round(repeats),
            apy: rate(v.apy),
            borrowApy: rate(v.borrowApy),
            seen: readSeen(v.seen),
          }
        : null;
    }
  }
}

function readArrow(v: unknown, boxes: Set<string>): Arrow | null {
  if (!isObj(v)) return null;
  const key = id(v.id);
  const from = id(v.from);
  const to = id(v.to);
  const mode = v.mode === 'amount' ? 'amount' : v.mode === 'pct' ? 'pct' : null;
  const value = num(v.value, 0, mode === 'pct' ? 1 : 1e15);
  if (!key || !from || !to || !mode || value === null) return null;
  if (from === to || !boxes.has(from) || !boxes.has(to)) return null;
  return { id: key, from, to, mode, value };
}

function readPrices(v: unknown): Record<string, number> {
  if (!isObj(v)) return {};
  return Object.fromEntries(
    Object.entries(v)
      .slice(0, 200)
      .flatMap(([k, p]) => {
        const n = num(p, 1e-12, 1e12);
        return k.length <= 160 && k !== '__proto__' && n !== null ? [[k, n]] : [];
      }),
  );
}

const uniq = <T extends { id: string }>(list: T[]) => [
  ...new Map(list.map((x) => [x.id, x])).values(),
];

export function readStrategy(v: unknown): Strategy | null {
  if (!isObj(v) || !Array.isArray(v.boxes) || !Array.isArray(v.arrows)) return null;
  const key = id(v.id);
  const name = str(v.name, 80);
  if (!key || !name) return null;
  const boxes = uniq(v.boxes.slice(0, MAX_BOXES).flatMap((b) => readBox(b) ?? []));
  const known = new Set(boxes.map((b) => b.id));
  let arrows = uniq(v.arrows.slice(0, MAX_ARROWS).flatMap((a) => readArrow(a, known) ?? []));
  // A circle cannot be drawn; one in a hand-made link loses the arrows that close it.
  const inOrder = new Set(orderOf(boxes, arrows));
  if (inOrder.size < boxes.length)
    arrows = arrows.filter((a) => inOrder.has(a.from) && inOrder.has(a.to));
  return {
    id: key,
    name,
    createdAt: num(v.createdAt, 0, 1e14) ?? 0,
    updatedAt: num(v.updatedAt, 0, 1e14) ?? 0,
    boxes,
    arrows,
    prices: readPrices(v.prices),
    seenPrices: readPrices(v.seenPrices),
  };
}

export function readSaved(text: string | null): Saved {
  const none: Saved = { list: [], open: null };
  if (!text) return none;
  try {
    const v: unknown = JSON.parse(text);
    if (!isObj(v) || !Array.isArray(v.list)) return none;
    const list = uniq(v.list.slice(0, MAX_STRATEGIES).flatMap((s) => readStrategy(s) ?? []));
    const open = list.some((s) => s.id === v.open) ? (v.open as string) : (list[0]?.id ?? null);
    return { list, open };
  } catch {
    return none;
  }
}

export const writeSaved = (s: Saved): string => JSON.stringify({ v: VERSION, ...s });

// --- share link --------------------------------------------------------------------------------

export function encodeLink(s: Strategy): string {
  const bytes = new TextEncoder().encode(
    JSON.stringify({
      v: VERSION,
      s: { ...s, boxes: s.boxes.map((b) => ({ ...b, x: Math.round(b.x), y: Math.round(b.y) })) },
    }),
  );
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return LINK + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The strategy in an address's "#…" part; null when there is none or it cannot be read. */
export function decodeLink(hash: string): Strategy | null {
  const h = hash.replace(/^#/, '');
  if (!h.startsWith(LINK) || h.length > 200_000) return null;
  try {
    const bin = atob(h.slice(LINK.length).replace(/-/g, '+').replace(/_/g, '/'));
    const v: unknown = JSON.parse(
      new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))),
    );
    return isObj(v) ? readStrategy(v.s) : null;
  } catch {
    return null;
  }
}

export const isPlanLink = (hash: string) => hash.replace(/^#/, '').startsWith(LINK);
