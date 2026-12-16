'use client';

import { TextBone } from '@/components/skeleton';
import { Card, CardHeader } from '@/components/ui';
import { asOfLabel } from '@/lib/as-of';
import { date, pct } from '@/lib/format';
import { PAST_DAYS, pastResults, sinceAdded } from '@/lib/strategy/past';
import { SMALL_BUTTON } from './fields';
import { price, rateOf } from './text';
import { nameOf, type Plan } from './use-plan';
import { usePast } from './use-past';

const HEAD = 'px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6';
const TH = 'px-2 py-3 font-medium sm:px-3';
const TD = 'px-2 py-3 text-right font-mono tabular-nums sm:px-3';
const FIRST = 'pl-4 text-left sm:pl-5 lg:pl-7';
const LAST = 'pr-4 text-right sm:pr-5 lg:pr-7';
const FOOT = 'border-t border-rule px-4 py-4 text-[13px] text-muted sm:px-5 lg:px-7';

const list = (names: string[]) =>
  names.length > 2
    ? `${names.slice(0, 2).join('. ')}. And ${names.length - 2} more`
    : names.join('. ');

/** Today's plan at the rates of the last week, month, quarter and year, where we stored them. */
export function InThePast({ p, show }: { p: Plan; show: (v: number) => string }) {
  const state = usePast(p.r);
  const rows = state.status === 'ready' ? pastResults(p.s, p.cat, p.r, state.past) : null;
  const used = state.status === 'ready' ? Object.values(state.past).flatMap((x) => x ?? []) : [];
  const sources = [...new Set(used.map((x) => x.source))];
  const ends = used.flatMap((x) => Object.values(x.windows).map((w) => w.to));
  return (
    <Card className="overflow-hidden">
      <div className={HEAD}>
        <CardHeader
          title="The same plan in the past"
          subtitle="Today’s amounts and prices at the rates of that time. Past results say nothing about the next ones"
        />
      </div>
      {state.status === 'failed' ? (
        <div className={`${FOOT} flex flex-wrap items-center gap-3`}>
          The stored rates did not load.
          <button type="button" onClick={state.retry} className={SMALL_BUTTON}>
            Try again
          </button>
        </div>
      ) : (
        <>
          <table className="w-full text-[14px]" aria-busy={rows ? undefined : true}>
            <thead>
              <tr className="border-y border-rule bg-wash text-[13px] text-muted">
                <th scope="col" className={`${TH} ${FIRST}`}>
                  Last
                </th>
                <th scope="col" className={`${TH} text-right`}>
                  Earned
                </th>
                <th scope="col" className={`${TH} hidden text-right sm:table-cell`}>
                  Interest paid
                </th>
                <th scope="col" className={`${TH} ${LAST}`}>
                  Net APY
                </th>
              </tr>
            </thead>
            <tbody>
              {PAST_DAYS.map((days, i) => {
                const x = rows?.[i];
                return (
                  <tr key={days} className="h-16 border-b border-rule last:border-0 sm:h-[46px]">
                    <th
                      scope="row"
                      className={`py-3 pr-2 font-normal whitespace-nowrap text-ink ${FIRST}`}
                    >
                      {days} days
                    </th>
                    {!x ? (
                      <td colSpan={3} className={`py-3 pl-2 ${LAST}`}>
                        <TextBone w="40%" className="justify-end" />
                      </td>
                    ) : x.ok ? (
                      <>
                        <td className={TD}>{show(x.earned)}</td>
                        <td className={`${TD} hidden sm:table-cell`}>
                          {show(x.interest).replace(/^\+/, '')}
                        </td>
                        <td className={`${TD} ${LAST}`}>{pct(x.net)}</td>
                      </>
                    ) : (
                      <td
                        colSpan={3}
                        className={`py-2 pl-2 text-right text-[13px] leading-4 wrap-anywhere text-muted sm:py-3 sm:leading-normal ${LAST}`}
                      >
                        {list(
                          x.missing.map(
                            (m) =>
                              `${nameOf(p, m.id)}: ${m.keptDays !== null && m.keptDays < days ? `rates kept for ${m.keptDays} days` : m.since === null ? 'no stored rates' : `stored since ${date(m.since)}`}`,
                          ),
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className={`${FOOT} flex min-h-[156px] flex-col gap-1 sm:min-h-[76px]`}>
            <p>
              {sources.length
                ? `From: ${sources.join('; ')}.${ends.length ? ` Newest read of the oldest series: ${asOfLabel(Math.min(...ends))}.` : ''}`
                : 'From stored share prices and market rates.'}
            </p>
            <p>Rates you typed, rewards, price moves and liquidations are not part of it.</p>
          </div>
        </>
      )}
    </Card>
  );
}

/** What changed since the steps were put down. Nothing on the day the plan is made. */
export function SinceAdded({ p }: { p: Plan }) {
  const { s, cat, r } = p;
  const since = sinceAdded(s, cat, cat.now);
  if (!since) return null;
  const first = date(since.from);
  const last = date(since.to);
  const steps = r.order.flatMap((id) => {
    const now = r.boxes.get(id)!;
    const a = rateOf(since.before.boxes.get(id)!);
    const b = rateOf(now);
    if (!('seen' in now.box) || !now.counted || a === null || b === null) return [];
    return Math.abs(a - b) >= 0.00005
      ? [{ id, name: nameOf(p, id), was: pct(a), now: pct(b) }]
      : [];
  });
  const moved = (key: string) => {
    const was = s.seenPrices[key];
    const now = cat.tokens.get(key)?.usd;
    return was && now ? { was, now } : null;
  };
  const prices = r.starts.flatMap(({ token }) => {
    const m = moved(token.key);
    return m && Math.abs(m.now / m.was - 1) >= 0.0005
      ? [
          {
            id: token.key,
            name: `Price of ${token.symbol}`,
            was: price(m.was),
            now: price(m.now),
          },
        ]
      : [];
  });
  // The LTV a loan opened on that day would have by now, from the two prices alone.
  const loans = r.loans.flatMap((l) => {
    const pair = r.boxes.get(l.boxId)?.pair;
    const c = pair && moved(pair.collateral);
    const d = pair && moved(pair.loan);
    const now = c && d ? (l.ltv * (d.now / d.was)) / (c.now / c.was) : null;
    return now !== null && Math.abs(now - l.ltv) >= 0.0005
      ? [
          {
            id: `ltv:${l.boxId}`,
            name: `LTV of ${nameOf(p, l.boxId)}, if opened then`,
            was: pct(l.ltv, 1),
            now: `${pct(now, 1)} of ${pct(l.liqLtv, 1)}`,
          },
        ]
      : [];
  });
  const a = since.before.netApy;
  const b = r.netApy;
  const diff = a !== null && b !== null ? (b - a) * 100 : null;
  const rows = [
    { id: 'net', name: 'Total net APY', was: pct(a), now: pct(b) },
    ...steps,
    ...prices,
    ...loans,
  ];
  return (
    <Card className="overflow-hidden">
      <div className={HEAD}>
        <CardHeader
          title="Since you added the steps"
          subtitle={`Each step at its rate on the day it was added, ${first === last ? first : `${first} to ${last}`}, beside today’s`}
        />
      </div>
      <table className="w-full text-[14px]">
        <thead>
          <tr className="border-y border-rule bg-wash text-[13px] text-muted">
            <th scope="col" className={`${TH} ${FIRST}`}>
              <span className="sr-only">Figure</span>
            </th>
            <th scope="col" className={`${TH} text-right`}>
              Then
            </th>
            <th scope="col" className={`${TH} ${LAST}`}>
              Now
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x.id} className="border-b border-rule align-top last:border-0">
              <th scope="row" className={`py-3 pr-2 font-normal wrap-anywhere text-ink ${FIRST}`}>
                {x.name}
              </th>
              <td className={`${TD} text-muted`}>{x.was}</td>
              <td className={`${TD} ${LAST}`}>{x.now}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className={`${FOOT} flex flex-col gap-1`}>
        <p>
          {diff === null
            ? ''
            : Math.abs(diff) < 0.005
              ? 'The net APY has not changed. '
              : `The net APY is ${Math.abs(diff).toFixed(2)} points ${diff > 0 ? 'higher' : 'lower'} than then. `}
          Amounts and prices are today’s on both sides of it. Sources and dates are under Every
          step.
        </p>
        {since.typed ? (
          <p>
            {since.typed === 1
              ? 'One step uses a rate you typed'
              : `${since.typed} steps use rates you typed`}
            , the same on both sides.
          </p>
        ) : null}
        {since.gone ? (
          <p>
            {since.gone === 1 ? 'One step is' : `${since.gone} steps are`} at a place that is closed
            or no longer in our data, so it is left out of both sides.
          </p>
        ) : null}
      </div>
    </Card>
  );
}
