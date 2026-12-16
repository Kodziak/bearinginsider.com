/**
 * Three plans to open and change. They are built from today's data by size (the largest place that
 * takes the token, the market with the most left to borrow), never by rate, so they say nothing
 * about what is better. One that the data cannot fill is left out.
 */
import { byTvl } from '../asset-routes';
import type { Catalog } from './catalog';
import {
  addBox,
  borrowBox,
  depositBox,
  holdBox,
  loopBox,
  newStrategy,
  patchBox,
  startBox,
  tidy,
} from './edit';
import type { Box, Place, Strategy } from './model';

export interface Example {
  id: string;
  title: string;
  text: string;
  build: (now: number) => Strategy;
}

const AT = { x: 0, y: 0 };
const largest = (list: Place[], kind?: Place['kind']) =>
  list
    .filter(
      (p) =>
        (!kind || p.kind === kind) && p.apy !== null && p.exit !== null && !p.unranked && !p.access,
    )
    .toSorted(byTvl)[0];

function plan(
  name: string,
  now: number,
  steps: [box: Box, from: number, share: number][],
): Strategy {
  let s = newStrategy(name, now);
  const ids: string[] = [];
  for (const [box, from, share] of steps) {
    s = addBox(s, box, from < 0 ? null : ids[from]!, share);
    ids.push(box.id);
  }
  return tidy(s);
}

export function examples(cat: Catalog): Example[] {
  const out: Example[] = [];
  const usdc = cat.tokens.get('1:USDC');
  const wbtc = cat.tokens.get('1:WBTC');
  if (!usdc) return out;
  const vault = largest(cat.placesFor(usdc.key), 'vault');
  const market = largest(cat.placesFor(usdc.key), 'supply');
  const pair = wbtc && cat.pairsFor(wbtc.key).find((p) => p.loan === usdc.key);
  const loop = cat
    .loopsFor(usdc.key)
    .filter((l) => l.collateralApy !== null)
    .toSorted((a, b) => b.availableUsd - a.availableUsd)[0];

  if (wbtc && pair && vault)
    out.push({
      id: 'btc',
      title: '10 WBTC: borrow dollars and deposit them',
      text: `Part of the WBTC backs a USDC loan on ${pair.venue}, the loan goes into a vault, the rest is held`,
      build: (now) => {
        const loan = borrowBox(pair, usdc, now, AT);
        const s = plan('Example: borrow against WBTC', now, [
          [startBox(wbtc, 10, AT), -1, 0],
          [loan, 0, 0.6],
          [depositBox(vault, now, AT), 1, 1],
          [holdBox(AT), 0, 0.4],
        ]);
        return patchBox(s, loan.id, { ltv: Math.min(0.4, pair.maxLtv) });
      },
    });
  if (vault && market)
    out.push({
      id: 'split',
      title: '1,000,000 USDC in three places',
      text: 'Half in the largest vault, 30% in the largest lending market, the rest held',
      build: (now) =>
        plan('Example: split USDC', now, [
          [startBox(usdc, 1_000_000, AT), -1, 0],
          [depositBox(vault, now, AT), 0, 0.5],
          [depositBox(market, now, AT), 0, 0.3],
          [holdBox(AT), 0, 0.2],
        ]),
    });
  if (loop && vault)
    out.push({
      id: 'loop',
      title: '500,000 USDC: a loop beside a vault',
      text: `${loop.name}, with the other half in a vault`,
      build: (now) => {
        const l = loopBox(loop, now, AT);
        const s = plan('Example: loop and vault', now, [
          [startBox(usdc, 500_000, AT), -1, 0],
          [l, 0, 0.5],
          [depositBox(vault, now, AT), 0, 0.5],
        ]);
        return patchBox(s, l.id, { repeats: 2 });
      },
    });
  return out;
}
