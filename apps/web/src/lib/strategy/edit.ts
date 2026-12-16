/** Changes to a strategy. Pure: each takes one and returns the next, so undo is a list of them. */
import type { Catalog } from './catalog';
import { canConnect, orderOf, run } from './engine';
import {
  MAX_ARROWS,
  MAX_BOXES,
  type Arrow,
  type Box,
  type Loop,
  type Pair,
  type Place,
  type Strategy,
  type Token,
} from './model';

export const BOX_W = 264;
/** Height a box takes in the tidy layout; boxes are drawn to fit inside it. */
export const BOX_H = 150;
const GAP_X = 136;
const GAP_Y = 34;

export const uid = (): string => {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => (b % 36).toString(36)).join('');
};

export const newStrategy = (name: string, now: number): Strategy => ({
  id: uid(),
  name,
  createdAt: now,
  updatedAt: now,
  boxes: [],
  arrows: [],
  prices: {},
  seenPrices: {},
});

// --- new boxes ---------------------------------------------------------------------------------

type At = { x: number; y: number };
const seenNow = (apy: number | null, at: number, borrowApy?: number) => ({
  apy,
  at,
  ...(borrowApy === undefined ? {} : { borrowApy }),
});

export const startBox = (t: Token, amount: number, at: At): Box => ({
  id: uid(),
  kind: 'start',
  label: t.symbol,
  token: t.key,
  amount,
  ...at,
});
export const depositBox = (p: Place, now: number, at: At): Box => ({
  id: uid(),
  kind: 'deposit',
  label: p.name,
  place: p.id,
  apy: null,
  seen: seenNow(p.apy, now),
  ...at,
});
/** A new loan starts at half of what the market allows: a neutral middle, changed on the box. */
export const borrowBox = (p: Pair, loan: Token | undefined, now: number, at: At): Box => ({
  id: uid(),
  kind: 'borrow',
  label: `${loan?.symbol ?? 'Loan'} on ${p.venue}`,
  pair: p.id,
  ltv: Math.round(p.maxLtv * 50) / 100,
  borrowApy: null,
  seen: seenNow(p.supplyApy, now, p.borrowApy),
  ...at,
});
export const loopBox = (l: Loop, now: number, at: At): Box => ({
  id: uid(),
  kind: 'loop',
  label: l.name,
  loop: l.id,
  repeats: 1,
  ltv: Math.round(l.maxLtv * 50) / 100,
  apy: null,
  borrowApy: null,
  seen: seenNow(l.collateralApy, now, l.borrowApy),
  ...at,
});
export const convertBox = (t: Token, at: At): Box => ({
  id: uid(),
  kind: 'convert',
  label: t.symbol,
  token: t.key,
  cost: 0,
  ...at,
});
export const holdBox = (at: At): Box => ({ id: uid(), kind: 'hold', label: 'Hold', ...at });

// --- changes -----------------------------------------------------------------------------------

/** Share of a box's output that no arrow takes yet. */
export function freeShare(s: Strategy, cat: Catalog, id: string): number {
  const b = run(s, cat).boxes.get(id);
  return b && b.out > 0 ? Math.max(0, b.rest / b.out) : 1;
}

/** Free spot beside a box: the next column, under whatever is already there. */
export function spotAfter(s: Strategy, from: string | null): At {
  const src = s.boxes.find((b) => b.id === from);
  if (!src) {
    const bottom = s.boxes.filter((b) => b.kind === 'start').map((b) => b.y + BOX_H + GAP_Y);
    return { x: 0, y: bottom.length ? Math.max(...bottom) : 0 };
  }
  const x = src.x + BOX_W + GAP_X;
  let y = src.y;
  const hits = () =>
    s.boxes.find((b) => Math.abs(b.x - x) < BOX_W + 20 && Math.abs(b.y - y) < BOX_H + 12);
  for (let hit = hits(); hit; hit = hits()) y = hit.y + BOX_H + GAP_Y;
  return { x, y };
}

const round = (v: number) => Math.round(v * 1e6) / 1e6;

/** Adds a box and, with `from`, the arrow into it carrying `share` of that box's output. */
export function addBox(s: Strategy, box: Box, from: string | null, share: number): Strategy {
  if (s.boxes.length >= MAX_BOXES) return s;
  const next = { ...s, boxes: [...s.boxes, box] };
  return from ? addArrow(next, from, box.id, share) : next;
}

export function addArrow(s: Strategy, from: string, to: string, share: number): Strategy {
  if (s.arrows.length >= MAX_ARROWS) return s;
  const arrow: Arrow = { id: uid(), from, to, mode: 'pct', value: round(Math.min(1, share)) };
  return { ...s, arrows: [...s.arrows, arrow] };
}

/** Joins two boxes through a swap or a move to another chain. */
export function addVia(s: Strategy, from: string, to: string, via: Token, share: number): Strategy {
  const a = s.boxes.find((b) => b.id === from);
  const b = s.boxes.find((x) => x.id === to);
  if (!a || !b || s.boxes.length >= MAX_BOXES) return s;
  const mid = convertBox(via, { x: Math.round((a.x + b.x) / 2), y: Math.round((a.y + b.y) / 2) });
  return makeRoom(addArrow(addBox(s, mid, from, share), mid.id, to, 1), mid.id);
}

/** A box put between two others may cover one of them: everything from its column on moves right. */
function makeRoom(s: Strategy, id: string): Strategy {
  const m = s.boxes.find((b) => b.id === id)!;
  const covers = s.boxes.some(
    (b) => b.id !== id && Math.abs(b.x - m.x) < BOX_W + 24 && Math.abs(b.y - m.y) < BOX_H + 12,
  );
  return covers ? tidy(s) : s;
}

export const patchBox = (s: Strategy, id: string, patch: Partial<Box>): Strategy => ({
  ...s,
  boxes: s.boxes.map((b) => (b.id === id ? ({ ...b, ...patch } as Box) : b)),
});
export const patchArrow = (s: Strategy, id: string, patch: Partial<Arrow>): Strategy => ({
  ...s,
  arrows: s.arrows.map((a) => (a.id === id ? { ...a, ...patch } : a)),
});
export function remove(s: Strategy, ids: readonly string[]): Strategy {
  const gone = new Set(ids);
  return {
    ...s,
    boxes: s.boxes.filter((b) => !gone.has(b.id)),
    arrows: s.arrows.filter((a) => !gone.has(a.id) && !gone.has(a.from) && !gone.has(a.to)),
  };
}

/** A copy of one box with its settings, joined to nothing. */
export function duplicateBox(s: Strategy, id: string): { next: Strategy; id: string | null } {
  const b = s.boxes.find((x) => x.id === id);
  if (!b || s.boxes.length >= MAX_BOXES) return { next: s, id: null };
  const copy = { ...b, id: uid(), x: b.x + 28, y: b.y + BOX_H + GAP_Y };
  return { next: { ...s, boxes: [...s.boxes, copy] }, id: copy.id };
}

export function setPrice(s: Strategy, token: string, usd: number | null): Strategy {
  const prices = { ...s.prices };
  if (usd === null) delete prices[token];
  else prices[token] = usd;
  return { ...s, prices };
}

/** Columns by distance from the start money, rows in the order of the boxes they come from. */
export function tidy(s: Strategy): Strategy {
  const order = orderOf(s.boxes, s.arrows);
  const depth = new Map<string, number>();
  for (const id of order) {
    const into = s.arrows.filter((a) => a.to === id).map((a) => (depth.get(a.from) ?? 0) + 1);
    depth.set(id, into.length ? Math.max(...into) : 0);
  }
  // Rows follow the tree: each box sits level with the first of the boxes it feeds.
  const row = new Map<string, number>();
  const at = new Map<string, number>();
  const nextFree: number[] = [];
  let last = 0;
  const place = (id: string, floor: number): number => {
    const known = row.get(id);
    if (known !== undefined) return known;
    const d = depth.get(id) ?? 0;
    const kids = s.arrows.filter((a) => a.from === id).map((a) => a.to);
    let y = Math.max(floor, nextFree[d] ?? 0);
    row.set(id, y);
    nextFree[d] = y + 1;
    let k = y;
    kids.forEach((kid, i) => {
      if (row.has(kid)) return;
      const got = place(kid, i === 0 ? y : k + 1);
      if (i === 0) y = Math.max(y, got);
      k = got;
      last = Math.max(last, got);
    });
    row.set(id, y);
    nextFree[d] = Math.max(nextFree[d] ?? 0, y + 1);
    last = Math.max(last, y);
    return y;
  };
  let floor = 0;
  for (const id of order)
    if ((depth.get(id) ?? 0) === 0) {
      place(id, floor);
      floor = last + 1;
    }
  order.forEach((id) => at.set(id, row.get(id) ?? 0));
  return {
    ...s,
    boxes: s.boxes.map((b) => ({
      ...b,
      x: (depth.get(b.id) ?? 0) * (BOX_W + GAP_X),
      y: (at.get(b.id) ?? 0) * (BOX_H + GAP_Y),
    })),
  };
}

/**
 * The boxes as a stacked list: each under the first box that feeds it, indented by its distance
 * from the start money. Boxes nothing feeds come as their own roots, drafts last.
 */
export function stacked(
  s: Strategy,
): { box: Box; depth: number; arrow: Arrow | null; also: Arrow[] }[] {
  const out: ReturnType<typeof stacked> = [];
  const seen = new Set<string>();
  const byId = new Map(s.boxes.map((b) => [b.id, b]));
  const visit = (id: string, depth: number, arrow: Arrow | null) => {
    const box = byId.get(id);
    if (!box || seen.has(id)) return;
    seen.add(id);
    out.push({ box, depth, arrow, also: s.arrows.filter((a) => a.to === id && a !== arrow) });
    for (const a of s.arrows.filter((x) => x.from === id)) visit(a.to, depth + 1, a);
  };
  const fed = new Set(s.arrows.map((a) => a.to));
  const roots = s.boxes.filter((b) => !fed.has(b.id));
  for (const b of roots.toSorted((a, c) => Number(a.kind !== 'start') - Number(c.kind !== 'start')))
    visit(b.id, 0, null);
  for (const b of s.boxes) visit(b.id, 0, null);
  return out;
}

/** Boxes that could feed `id`, with what joining them would need. */
export function sourcesFor(s: Strategy, cat: Catalog, id: string) {
  return s.boxes.flatMap((b) => {
    if (b.id === id) return [];
    const c = canConnect(s, cat, b.id, id);
    return c.ok || c.via ? [{ box: b, via: c.ok ? null : c.via }] : [];
  });
}

/** Records today's price of every token in use, the first time it is seen. */
export function withSeenPrices(s: Strategy, cat: Catalog): Strategy {
  const r = run(s, cat);
  let seen = s.seenPrices;
  for (const st of r.boxes.values()) {
    const t = st.token;
    if (t?.usd && seen[t.key] === undefined) seen = { ...seen, [t.key]: t.usd };
  }
  return seen === s.seenPrices ? s : { ...s, seenPrices: seen };
}
