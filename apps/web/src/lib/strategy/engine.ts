/**
 * What a strategy does with money: how much reaches each box, what it earns and owes over time.
 * Pure, no I/O. The definitions:
 *
 *  - Yield follows the token. Shares put up as collateral keep earning at the place that issued
 *    them, so an arrow into a borrow box is a pledge: the money stays where it was. An arrow into
 *    any other box moves it.
 *  - The plan is opened at today's prices. A price the reader changes applies after that, and its
 *    effect is kept apart from the yield.
 *  - Every figure of the summary comes from one function, valueAt(day): the net APY is its change
 *    over 365 days, so it always agrees with the chart and the profit.
 *  - Rates are yearly compounded and held constant. Rewards are never added.
 */
import { backs, type Catalog } from './catalog';
import type { Arrow, Box, Loop, Pair, Place, Strategy, Token } from './model';

const YEAR = 365;
const EPS = 1e-9;

export interface BoxState {
  box: Box;
  /** False for a draft: no money reaches it, so it is not counted. */
  counted: boolean;
  /** Token it puts out (or, for a place, the token deposited). Null when it puts out nothing. */
  token: Token | null;
  place?: Place;
  pair?: Pair;
  loop?: Loop;
  /** Units of `token` the box puts out. */
  out: number;
  /** Units that left to another box, and units pledged to a loan. */
  moved: number;
  pledged: number;
  /** Units neither moved nor pledged. */
  rest: number;
  /** USD that came in, at opening prices. */
  inUsd: number;
  /** Rates used: the reader's own, else the stated ones. */
  apy: number | null;
  borrowApy: number | null;
  /** Loan and loop boxes. */
  leverage: number;
  debtUnits: number;
  ltv: number | null;
  /** USD that does not fit the place's room or the market's liquidity. */
  overUsd: number;
  /** Facts the box must show. */
  issues: Issue[];
}

export type Issue =
  | { kind: 'gone'; text: string }
  | { kind: 'no-input'; text: string }
  | { kind: 'no-rate'; text: string }
  | { kind: 'no-price'; text: string }
  | { kind: 'over'; text: string }
  | { kind: 'room'; text: string }
  | { kind: 'ltv'; text: string }
  | { kind: 'mismatch'; text: string };

export interface ArrowState {
  arrow: Arrow;
  units: number;
  usd: number;
  token: Token | null;
  pledge: boolean;
}

export interface Loan {
  boxId: string;
  venue: string;
  href: string;
  collateral: string;
  loan: string;
  collateralFamily: Token['family'];
  loanFamily: Token['family'];
  collateralUsd: number;
  debtUsd: number;
  ltv: number;
  liqLtv: number;
  /** Fall of the collateral's price, with the loan token's price unchanged, that reaches the threshold. */
  buffer: number;
  collateralPrice: number | null;
  /** Prices at which it can be liquidated; null when buffer is the only thing to state (a loop). */
  liqCollateralPrice: number | null;
  liqLoanPrice: number | null;
  /** First day within a year when interest alone takes it over the threshold; null when it does not. */
  liqDay: number | null;
  borrowApy: number;
}

export interface Result {
  boxes: Map<string, BoxState>;
  arrows: Map<string, ArrowState>;
  /** Boxes from the first money to the last. */
  order: string[];
  startUsd: number;
  /** Start tokens with units, one entry per token. */
  starts: { token: Token; units: number }[];
  /** Net value in USD on a day after opening, at the reader's prices. */
  valueAt(day: number): number;
  /** Interest paid by a day, USD. */
  borrowCostAt(day: number): number;
  /** Net value at once after opening minus the start: swap costs and changed prices. */
  openingEffectUsd: number;
  swapCostUsd: number;
  netApy: number | null;
  /** Rewards a year the places state, USD, not in any other figure. */
  rewardsUsd: number;
  loans: Loan[];
  /** USD in no place and not pledged: start money left over, loans not used. */
  freeUsd: number;
  exits: { boxId: string; label: string; basis: string | null }[];
  prices: { later(t: Token): number | null; open(t: Token): number | null };
}

/** The token's own yield (a product's share), zero for a plain token. */
const tokenApy = (t: Token | null) => t?.product?.apy ?? 0;

/** Box ids so that every arrow points forward; arrows closing a circle are ignored. */
export function orderOf(boxes: Box[], arrows: Arrow[]): string[] {
  const left = new Map(boxes.map((b) => [b.id, 0]));
  for (const a of arrows)
    if (left.has(a.to) && left.has(a.from)) left.set(a.to, left.get(a.to)! + 1);
  const queue = boxes.filter((b) => left.get(b.id) === 0).map((b) => b.id);
  const out: string[] = [];
  for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
    out.push(id);
    for (const a of arrows) {
      if (a.from !== id || !left.has(a.to)) continue;
      const n = left.get(a.to)! - 1;
      left.set(a.to, n);
      if (n === 0) queue.push(a.to);
    }
  }
  return out;
}

/** True when money leaving `from` can come back to it through `to`. */
export function closesCircle(arrows: Arrow[], from: string, to: string): boolean {
  const queue = [to];
  const seen = new Set(queue);
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    if (id === from) return true;
    for (const a of arrows)
      if (a.from === id && !seen.has(a.to)) {
        seen.add(a.to);
        queue.push(a.to);
      }
  }
  return false;
}

/** Leverage after depositing the borrowed money again `repeats` times: 1 + ltv + ltv² + … */
export function loopLeverage(ltv: number, repeats: number): number {
  let sum = 1;
  let part = 1;
  for (let i = 0; i < repeats; i++) {
    part *= ltv;
    sum += part;
  }
  return sum;
}

/** The token a box puts out when money leaves it, without running the whole plan. */
export function outputToken(box: Box, cat: Catalog, arrows: Arrow[], boxes: Box[]): Token | null {
  switch (box.kind) {
    case 'start':
    case 'convert':
      return cat.tokens.get(box.token) ?? null;
    case 'borrow':
      return cat.tokens.get(cat.pair(box.pair)?.loan ?? '') ?? null;
    case 'deposit':
      return cat.tokens.get(cat.places.get(box.place)?.token ?? '') ?? null;
    case 'loop':
      return cat.tokens.get(cat.loops.get(box.loop)?.token ?? '') ?? null;
    case 'hold': {
      const a = arrows.find((x) => x.to === box.id);
      const src = a && boxes.find((b) => b.id === a.from);
      return src && src.kind !== 'hold' ? outputToken(src, cat, arrows, boxes) : null;
    }
  }
}

/** The token a box takes; null when it takes any. */
export function inputToken(box: Box, cat: Catalog, arrows: Arrow[], boxes: Box[]): Token | null {
  if (box.kind === 'convert') return null;
  if (box.kind === 'borrow') return cat.tokens.get(cat.pair(box.pair)?.collateral ?? '') ?? null;
  return outputToken(box, cat, arrows, boxes);
}

export type Connection =
  | { ok: true }
  /** Joined through a swap or a move to another chain, into `via`. */
  | { ok: false; via: Token; text: string }
  | { ok: false; via: null; text: string };

const no = (text: string): Connection => ({ ok: false, via: null, text });

/** Whether an arrow may join two boxes, and what is missing when it may not. */
export function canConnect(
  s: Pick<Strategy, 'boxes' | 'arrows'>,
  cat: Catalog,
  from: string,
  to: string,
  chainName: (id: number) => string = String,
): Connection {
  const a = s.boxes.find((b) => b.id === from);
  const b = s.boxes.find((x) => x.id === to);
  if (!a || !b) return no('That box is no longer here.');
  if (a === b) return no('A box cannot feed itself.');
  if (b.kind === 'start') return no('Money starts in this box, so nothing can go into it.');
  if (a.kind === 'hold') return no('A hold box is an end: take the money from the box before it.');
  if (a.kind === 'loop') return no('A loop is an end: its collateral is already borrowed against.');
  if (s.arrows.some((x) => x.from === from && x.to === to))
    return no('These boxes are already joined.');
  if (closesCircle(s.arrows, from, to))
    return no('Money would go round in a circle. Use the ready-made loop for that.');
  const given = outputToken(a, cat, s.arrows, s.boxes);
  const wanted = inputToken(b, cat, s.arrows, s.boxes);
  if (a.kind === 'deposit') {
    const place = cat.places.get(a.place);
    if (b.kind !== 'borrow') return no('Money in a deposit stays there. It can only back a loan.');
    const pair = cat.pair(b.pair);
    if (!place || !pair || !backs(place, pair, cat.tokens))
      return no(
        `${pair?.venue ?? 'This market'} does not take a deposit in ${place?.name ?? a.label} as collateral.`,
      );
    return { ok: true };
  }
  if (b.kind === 'convert') {
    return given && given.key === b.token
      ? no(`It is already ${given.symbol} on ${chainName(given.chain)}.`)
      : { ok: true };
  }
  if (!wanted) return b.kind === 'hold' ? { ok: true } : no('This place is no longer in our data.');
  if (!given || given.key === wanted.key) return { ok: true };
  if (b.kind === 'hold')
    return no(`This box already holds ${wanted.symbol} on ${chainName(wanted.chain)}.`);
  // Product shares are bought by a deposit, not only by a swap: the swap is still offered.
  const text =
    given.symbol === wanted.symbol
      ? `${given.symbol} is on ${chainName(given.chain)}; this box takes it on ${chainName(wanted.chain)}.`
      : given.chain === wanted.chain
        ? `This box takes ${wanted.symbol}, not ${given.symbol}.`
        : `This box takes ${wanted.symbol} on ${chainName(wanted.chain)}, not ${given.symbol} on ${chainName(given.chain)}.`;
  return { ok: false, via: wanted, text };
}

export const convertTitle = (from: Token | null, to: Token | null): string =>
  from && to && from.symbol === to.symbol
    ? 'Move to another chain'
    : from && to && from.chain !== to.chain
      ? 'Swap and move'
      : 'Swap';

const grow = (apy: number, day: number) => (1 + apy) ** (day / YEAR);

const money = (v: number) =>
  `$${v.toLocaleString('en-US', { maximumFractionDigits: v < 10 ? 2 : 0 })}`;

export function run(s: Strategy, cat: Catalog): Result {
  const open = (t: Token) => t.usd ?? s.prices[t.key] ?? null;
  const later = (t: Token) => s.prices[t.key] ?? t.usd;
  const boxes = new Map<string, BoxState>();
  const arrows = new Map<string, ArrowState>();
  const order = orderOf(s.boxes, s.arrows);
  const byId = new Map(s.boxes.map((b) => [b.id, b]));
  const loans: Loan[] = [];
  /** Value and interest of every position as functions of the day, at later prices. */
  const worth: ((day: number) => number)[] = [];
  const interest: ((day: number) => number)[] = [];
  const exits: Result['exits'] = [];
  let startUsd = 0;
  let swapCostUsd = 0;
  let rewardsUsd = 0;
  let freeUsd = 0;
  const starts = new Map<string, { token: Token; units: number }>();

  const takes = (b: Box): boolean => {
    if (b.kind === 'hold') return true;
    const t = outputToken(b, cat, s.arrows, s.boxes);
    return t !== null && (b.kind !== 'convert' || open(t) !== null);
  };

  for (const id of order) {
    const box = byId.get(id)!;
    const inputs = s.arrows.filter((a) => a.to === id).flatMap((a) => arrows.get(a.id) ?? []);
    const st: BoxState = {
      box,
      counted: false,
      token: outputToken(box, cat, s.arrows, s.boxes),
      out: 0,
      moved: 0,
      pledged: 0,
      rest: 0,
      inUsd: inputs.reduce((n, a) => n + a.usd, 0),
      apy: null,
      borrowApy: null,
      leverage: 1,
      debtUnits: 0,
      ltv: null,
      overUsd: 0,
      issues: [],
    };
    boxes.set(id, st);
    const note = (kind: Issue['kind'], text: string) => st.issues.push({ kind, text });
    const inUnits = inputs.reduce((n, a) => n + a.units, 0);
    st.counted = box.kind === 'start' ? box.amount > 0 : inUnits > 0;
    // A start or a conversion names its token; the others name a place that may have left the data.
    if (!st.token && box.kind !== 'hold') {
      note('gone', 'Closed or no longer in our data, so it is not counted');
      st.counted = false;
    } else if (box.kind !== 'start' && !st.counted)
      note('no-input', 'No money reaches this box, so it is not counted');
    const px = st.token ? open(st.token) : null;
    if (st.token && px === null)
      note('no-price', `We hold no USD price for ${st.token.symbol}. Type one under Prices`);

    const wantKey = inputToken(box, cat, s.arrows, s.boxes)?.key;
    if (
      box.kind !== 'start' &&
      box.kind !== 'convert' &&
      wantKey &&
      inputs.some((a) => !a.pledge && a.token && a.token.key !== wantKey)
    )
      note('mismatch', 'An arrow brings another token than this box takes');

    switch (box.kind) {
      case 'start': {
        if (!st.token) break;
        st.out = box.amount;
        st.apy = st.token.product ? st.token.product.apy : null;
        startUsd += box.amount * (px ?? 0);
        const had = starts.get(box.token);
        starts.set(box.token, { token: st.token, units: (had?.units ?? 0) + box.amount });
        break;
      }
      case 'hold':
        st.out = inUnits;
        st.apy = st.token?.product ? st.token.product.apy : null;
        break;
      case 'convert': {
        if (!st.token || !px) break;
        const cost = st.inUsd * box.cost;
        swapCostUsd += cost;
        st.out = (st.inUsd - cost) / px;
        st.apy = st.token.product ? st.token.product.apy : null;
        break;
      }
      case 'deposit': {
        const place = cat.places.get(box.place);
        if (!place) break;
        st.place = place;
        st.out = inUnits;
        st.apy = box.apy ?? place.apy;
        if (st.apy === null && st.counted)
          note('no-rate', 'No rate in our data: counted as 0%. You can type your own');
        if (place.roomUsd !== null && st.inUsd > place.roomUsd + 0.5) {
          st.overUsd = st.inUsd - place.roomUsd;
          note(
            'room',
            `${money(st.overUsd)} does not fit: ${(place.roomLabel ?? 'room').toLowerCase()} is ${money(place.roomUsd)}`,
          );
        }
        if (st.counted) {
          if (place.rewardsApr) rewardsUsd += st.inUsd * place.rewardsApr;
          exits.push({
            boxId: id,
            label: place.exit?.label ?? 'Not stated',
            basis: place.exit?.basis ?? null,
          });
        }
        break;
      }
      case 'borrow': {
        const pair = cat.pair(box.pair);
        if (!pair || !st.token) break;
        st.pair = pair;
        st.borrowApy = box.borrowApy ?? pair.borrowApy;
        st.ltv = Math.min(box.ltv, pair.maxLtv);
        if (box.ltv > pair.maxLtv + EPS)
          note('ltv', `The market lends up to ${(pair.maxLtv * 100).toFixed(1)}%, so that is used`);
        if (!px || !st.counted) break;
        const debtUsd = st.inUsd * st.ltv;
        st.debtUnits = debtUsd / px;
        st.out = st.debtUnits;
        if (debtUsd > pair.availableUsd + 0.5) {
          st.overUsd = debtUsd - pair.availableUsd;
          note(
            'room',
            `${money(st.overUsd)} more than can be borrowed now (${money(pair.availableUsd)})`,
          );
        }
        break;
      }
      case 'loop': {
        const loop = cat.loops.get(box.loop);
        if (!loop) break;
        st.loop = loop;
        st.apy = box.apy ?? loop.collateralApy;
        st.borrowApy = box.borrowApy ?? loop.borrowApy;
        st.ltv = Math.min(box.ltv, loop.maxLtv);
        st.leverage = loopLeverage(st.ltv, box.repeats);
        st.out = inUnits;
        if (st.apy === null && st.counted)
          note('no-rate', 'No rate in our data: counted as 0%. You can type your own');
        if (box.ltv > loop.maxLtv + EPS)
          note('ltv', `The market lends up to ${(loop.maxLtv * 100).toFixed(1)}%, so that is used`);
        const debtUsd = st.inUsd * (st.leverage - 1);
        st.debtUnits = inUnits * (st.leverage - 1);
        if (debtUsd > loop.availableUsd + 0.5) {
          st.overUsd = debtUsd - loop.availableUsd;
          note(
            'room',
            `${money(st.overUsd)} more than can be borrowed now (${money(loop.availableUsd)})`,
          );
        }
        if (st.counted)
          exits.push({
            boxId: id,
            label: loop.exit?.label ?? 'Not stated',
            basis: loop.exit?.basis ?? null,
          });
        break;
      }
    }

    // Arrows out, in the order they were drawn: none can carry more than is left.
    let left = st.counted ? st.out : 0;
    let asked = 0;
    for (const a of s.arrows.filter((x) => x.from === id)) {
      const target = byId.get(a.to);
      if (!target) continue;
      const want = a.mode === 'pct' ? a.value * st.out : a.value;
      asked += want;
      // Money stays where it was when the next box cannot take it (gone, or nothing to price it by).
      const units = takes(target) ? Math.max(0, Math.min(left, want)) : 0;
      left -= units;
      const pledge = target.kind === 'borrow';
      if (pledge) st.pledged += units;
      else st.moved += units;
      arrows.set(a.id, { arrow: a, units, usd: units * (px ?? 0), token: st.token, pledge });
    }
    st.rest = Math.max(0, left);
    if (st.counted && asked > st.out * (1 + 1e-6) + EPS)
      note(
        'over',
        `The arrows ask for ${((asked / st.out) * 100).toFixed(0)}% of what is here; the last ones get what is left`,
      );
  }

  // Positions, once every arrow is known.
  for (const id of order) {
    const st = boxes.get(id)!;
    if (!st.counted) continue;
    const { box, token } = st;
    const p = token ? later(token) : null;
    const stay = st.out - st.moved;
    if (box.kind === 'loop') {
      const usd = st.out * (p ?? 0);
      const L = st.leverage;
      const c = st.apy ?? 0;
      const b = st.borrowApy ?? 0;
      worth.push((d) => usd * (L * grow(c, d) - (L - 1) * grow(b, d)));
      interest.push((d) => usd * (L - 1) * (grow(b, d) - 1));
      if (L > 1 && st.loop && token) {
        const ltv = (L - 1) / L;
        loans.push({
          boxId: id,
          venue: st.loop.venue,
          href: st.loop.href,
          collateral: st.loop.name,
          loan: token.symbol,
          collateralFamily: token.family,
          loanFamily: token.family,
          collateralUsd: usd * L,
          debtUsd: usd * (L - 1),
          ltv,
          liqLtv: st.loop.liqLtv,
          buffer: 1 - ltv / st.loop.liqLtv,
          collateralPrice: null,
          liqCollateralPrice: null,
          liqLoanPrice: null,
          liqDay: firstDay((d) => (ltv * grow(b, d)) / grow(c, d) >= st.loop!.liqLtv),
          borrowApy: b,
        });
      }
      continue;
    }
    if (token && stay > 0) {
      const usd = stay * (p ?? 0);
      const rate = box.kind === 'deposit' ? (st.apy ?? 0) : tokenApy(token);
      worth.push((d) => usd * grow(rate, d));
      if (box.kind !== 'deposit' && box.kind !== 'hold') freeUsd += st.rest * (p ?? 0);
    }
    if (box.kind === 'borrow' && st.pair && token) {
      const b = st.borrowApy ?? 0;
      const debt = st.debtUnits * (p ?? 0);
      worth.push((d) => -debt * grow(b, d));
      interest.push((d) => debt * (grow(b, d) - 1));
      const inputs = s.arrows.filter((a) => a.to === id).flatMap((a) => arrows.get(a.id) ?? []);
      /** Collateral by source: its own yield, plus what the pool pays unless the source is that pool. */
      const parts = inputs.flatMap((a) => {
        const src = boxes.get(a.arrow.from)!;
        if (!a.token) return [];
        const usd = a.units * (later(a.token) ?? 0);
        const own = src.box.kind === 'deposit' ? (src.apy ?? 0) : tokenApy(a.token);
        const extra = src.place && src.place.id === st.pair!.reserve ? 0 : st.pair!.supplyApy;
        return [{ usd, own, extra }];
      });
      for (const x of parts)
        if (x.extra) worth.push((d) => x.usd * grow(x.own, d) * (grow(x.extra, d) - 1));
      const collateralUsd = parts.reduce((n, x) => n + x.usd, 0);
      const collAt = (d: number) =>
        parts.reduce((n, x) => n + x.usd * grow(x.own, d) * grow(x.extra, d), 0);
      const ltv = collateralUsd > 0 ? debt / collateralUsd : 0;
      const liq = st.pair.liqLtv;
      const col = inputs[0]?.token ?? null;
      const colPrice = col ? later(col) : null;
      const buffer = 1 - ltv / liq;
      loans.push({
        boxId: id,
        venue: st.pair.venue,
        href: st.pair.href,
        collateral: col?.symbol ?? '',
        loan: token.symbol,
        collateralFamily: col?.family ?? 'OTHER',
        loanFamily: token.family,
        collateralUsd,
        debtUsd: debt,
        ltv,
        liqLtv: liq,
        buffer,
        collateralPrice: colPrice,
        liqCollateralPrice: colPrice === null || debt <= 0 ? null : colPrice * (1 - buffer),
        liqLoanPrice: p === null || ltv <= 0 ? null : (p * liq) / ltv,
        liqDay: debt > 0 ? firstDay((d) => debt * grow(b, d) >= liq * collAt(d)) : null,
        borrowApy: b,
      });
    }
  }

  const valueAt = (d: number) => worth.reduce((n, f) => n + f(d), 0);
  const v0 = valueAt(0);
  return {
    boxes,
    arrows,
    order,
    startUsd,
    starts: [...starts.values()],
    valueAt,
    borrowCostAt: (d) => interest.reduce((n, f) => n + f(d), 0),
    openingEffectUsd: v0 - startUsd,
    swapCostUsd,
    netApy: v0 > 0 ? valueAt(YEAR) / v0 - 1 : null,
    rewardsUsd,
    loans,
    freeUsd,
    exits,
    prices: { open, later },
  };
}

function firstDay(hit: (day: number) => boolean): number | null {
  for (let d = 0; d <= YEAR; d++) if (hit(d)) return d;
  return null;
}
