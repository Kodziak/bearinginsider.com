'use client';

import { useMemo, useState } from 'react';
import { chainLabel } from '@/lib/format';
import type { Catalog } from '@/lib/strategy/catalog';
import * as edit from '@/lib/strategy/edit';
import { canConnect, run, type Result } from '@/lib/strategy/engine';
import { MAX_BOXES, type Box, type Strategy, type Token } from '@/lib/strategy/model';
import type { Pick } from './place-picker';
import { change } from './store';
import { kindOf, onChain, titleOf } from './text';

export type Selection = { type: 'box' | 'arrow'; id: string } | null;
export interface Message {
  text: string;
  action?: { label: string; run: () => void };
}
/** Choosing where the money of a box goes; `at` is where the arrow was let go on the board. */
export interface Placing {
  from: string;
  at: { x: number; y: number } | null;
}

export interface Plan {
  s: Strategy;
  cat: Catalog;
  r: Result;
  sel: Selection;
  select: (s: Selection) => void;
  message: Message | null;
  say: (m: Message | null) => void;
  placing: Placing | null;
  setPlacing: (p: Placing | null) => void;
  starting: boolean;
  setStarting: (v: boolean) => void;
  connect: (from: string, to: string) => void;
  place: (p: Pick) => void;
  start: (t: Token, amount: number) => void;
  removeAll: (ids: string[]) => void;
  duplicate: (id: string) => void;
  tidyUp: () => void;
  /** Goes up each time the board should bring every box into view. */
  fit: number;
}

const NOTHING_LEFT: Message = {
  text: 'Nothing is left in that box, so the new arrow carries 0%. Lower another arrow first.',
};

/** Everything the board, the list and the panel can do with the open strategy. */
export function usePlan(s: Strategy, cat: Catalog): Plan {
  const r = useMemo(() => run(s, cat), [s, cat]);
  const [picked, select] = useState<Selection>(null);
  const [message, say] = useState<Message | null>(null);
  const [placing, setPlacing] = useState<Placing | null>(null);
  const [fit, setFit] = useState(0);
  const [starting, setStarting] = useState(false);
  // A selection can outlive what it points at (undo, delete, another strategy).
  const alive =
    picked &&
    (picked.type === 'box'
      ? s.boxes.some((b) => b.id === picked.id)
      : s.arrows.some((a) => a.id === picked.id));
  const sel = alive ? picked : null;
  const full = () => {
    if (s.boxes.length < MAX_BOXES) return false;
    say({ text: `A strategy holds up to ${MAX_BOXES} boxes.` });
    return true;
  };

  const connect = (from: string, to: string) => {
    const c = canConnect(s, cat, from, to, chainLabel);
    const share = edit.freeShare(s, cat, from);
    if (c.ok) {
      const next = edit.addArrow(s, from, to, share);
      change(() => next);
      const arrow = next.arrows.at(-1);
      if (arrow) select({ type: 'arrow', id: arrow.id });
      say(share > 0 ? null : NOTHING_LEFT);
      return;
    }
    const via = c.via;
    if (!via) {
      say({ text: c.text });
      return;
    }
    say({
      text: c.text,
      action: {
        label: `Add a box that turns it into ${onChain(via)}`,
        run: () => {
          if (full()) return;
          change((x) => edit.addVia(x, from, to, via, edit.freeShare(x, cat, from)));
          setFit((n) => n + 1);
          say(share > 0 ? null : NOTHING_LEFT);
        },
      },
    });
  };

  const add = (box: Box, from: string | null) => {
    change((x) => edit.addBox(x, box, from, from ? edit.freeShare(x, cat, from) : 0));
    select({ type: 'box', id: box.id });
    say(null);
  };

  return {
    s,
    cat,
    r,
    sel,
    select,
    message,
    say,
    placing,
    setPlacing,
    starting,
    setStarting,
    connect,
    place: (p) => {
      if (!placing || full()) return setPlacing(null);
      const at = placing.at ?? edit.spotAfter(s, placing.from);
      const now = Date.now();
      add(
        p.kind === 'deposit'
          ? edit.depositBox(p.place, now, at)
          : p.kind === 'borrow'
            ? edit.borrowBox(p.pair, cat.tokens.get(p.pair.loan), now, at)
            : p.kind === 'loop'
              ? edit.loopBox(p.loop, now, at)
              : p.kind === 'convert'
                ? edit.convertBox(p.token, at)
                : edit.holdBox(at),
        placing.from,
      );
      if (!placing.at) setFit((n) => n + 1);
      setPlacing(null);
    },
    fit,
    tidyUp: () => {
      change(edit.tidy);
      setFit((n) => n + 1);
    },
    start: (t, amount) => {
      setStarting(false);
      if (!full()) add(edit.startBox(t, amount, edit.spotAfter(s, null)), null);
      setFit((n) => n + 1);
    },
    removeAll: (ids) => {
      change((x) => edit.remove(x, ids));
      say(null);
    },
    duplicate: (id) => {
      if (full()) return;
      const d = edit.duplicateBox(s, id);
      change(() => d.next);
      setFit((n) => n + 1);
      if (d.id) select({ type: 'box', id: d.id });
    },
  };
}

/** What can still be done with the money of a box: the label of its button, null when nothing. */
export function nextStep(p: Plan, id: string): { label: string; units: number } | null {
  const st = p.r.boxes.get(id);
  if (!st?.counted || !st.token || st.rest <= st.out * 1e-6) return null;
  const { kind } = st.box;
  if (kind === 'hold' || kind === 'loop') return null;
  if (kind === 'deposit')
    return st.place && p.cat.pairsForPlace(st.place).length
      ? { label: 'Borrow against it', units: st.rest }
      : null;
  return { label: 'Place it', units: st.rest };
}

export const nameOf = (p: Plan, id: string): string => {
  const b = p.s.boxes.find((x) => x.id === id);
  if (!b) return '';
  const title = titleOf(b, p.r.boxes.get(id), p.cat);
  return b.kind === 'convert'
    ? `${kindOf(b, p.s, p.cat)} ${title.charAt(0).toLowerCase()}${title.slice(1)}`
    : b.kind === 'hold'
      ? `Hold ${title}`
      : title;
};
