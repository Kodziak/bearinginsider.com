'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Avatar, Card, CardHeader } from '@/components/ui';
import { asOfLabel, oldest } from '@/lib/as-of';
import { chainLabel, initials, pct, usd } from '@/lib/format';
import { setPrice } from '@/lib/strategy/edit';
import { HORIZONS, type Token } from '@/lib/strategy/model';
import { Choice, NumberField } from './fields';
import { ProjectionChart } from './projection-chart';
import { change } from './store';
import {
  dollars,
  exitRank,
  kindOf,
  liquidationText,
  logoOf,
  price,
  titleOf,
  units,
  unitsFine,
} from './text';
import { nextStep, type Plan } from './use-plan';

/** What the plan comes to: one function of the day behind every figure (engine.ts, valueAt). */
export function Summary({ p }: { p: Plan }) {
  const { r, s, cat } = p;
  // One kind of start money can be the unit of the result; several only meet in dollars.
  const only = r.starts.length === 1 ? r.starts[0]!.token : null;
  const unitPrice = only ? r.prices.later(only) : null;
  const canUnit = only !== null && unitPrice !== null && only.family !== 'USD';
  const [want, setWant] = useState<'token' | 'usd'>('token');
  const inToken = canUnit && want === 'token';
  const show = (v: number) =>
    inToken ? `${v < 0 ? '−' : ''}${units(Math.abs(v) / unitPrice!)} ${only!.symbol}` : dollars(v);
  const more = (v: number) =>
    v > 0 && !/^\$?0(\.0+)?( |$)/.test(show(v)) ? `+${show(v)}` : show(v);

  const counted = r.order.map((id) => r.boxes.get(id)!).filter((b) => b.counted);
  const v0 = r.valueAt(0);
  const exits = r.exits.map((e) => ({ ...e, rank: exitRank(e.label) }));
  const unknownExits = exits.filter((e) => e.label === 'Not stated').length;
  const longest = exits
    .filter((e) => e.label !== 'Not stated')
    .toSorted((a, b) => b.rank - a.rank)[0];
  const effect = r.openingEffectUsd + r.swapCostUsd;
  const typed = Object.keys(s.prices).some((k) => cat.tokens.get(k)?.usd);
  const noRate = counted.filter((b) => b.issues.some((i) => i.kind === 'no-rate')).length;
  const asOf = oldest(
    ...counted.flatMap((b) => [(b.place ?? b.pair ?? b.loop)?.asOf, b.token?.priceAt]),
  );
  const free = counted.filter((b) => b.box.kind !== 'deposit' && nextStep(p, b.box.id));
  const owed = r.loans.filter((l) => l.debtUsd > 0);

  return (
    <>
      <Card className="p-4 sm:p-5 lg:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <CardHeader
            title="What it comes to"
            subtitle={`Today’s rates held for a year, compounded, rewards not included${asOf ? `. As of ${asOfLabel(asOf)}, the oldest read behind it` : ''}`}
          />
          {canUnit ? (
            <Choice
              label="Show results in"
              value={want}
              onChange={setWant}
              options={[
                { value: 'token', label: only!.symbol },
                { value: 'usd', label: 'USD' },
              ]}
            />
          ) : null}
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-5 md:grid-cols-4">
          <Figure label="Total net APY" value={pct(r.netApy)} big />
          {HORIZONS.map((d) => (
            <Figure key={d} label={`Earned in ${d} days`} value={more(r.valueAt(d) - v0)} big />
          ))}
          <Figure
            label="You start with"
            value={show(r.startUsd)}
            note={inToken ? usd(r.startUsd) : null}
          />
          <Figure
            label="Interest paid in a year"
            value={show(r.borrowCostAt(365))}
            note="Already taken off"
          />
          <Figure
            label="Not placed"
            value={show(r.freeUsd)}
            note={
              free.length ? (
                <button
                  type="button"
                  onClick={() => p.setPlacing({ from: free[0]!.box.id, at: null })}
                  className="-my-3 py-3 text-left text-accent hover:underline"
                >
                  See where it can go
                </button>
              ) : null
            }
          />
          <Figure
            label="Longest exit"
            value={longest?.label ?? (unknownExits ? 'Not stated' : 'Nothing deposited')}
            text
            note={unknownExits && longest ? `${unknownExits} not stated` : null}
          />
        </dl>
        <div className="mt-7">
          <ProjectionChart
            label="Net value"
            valueAt={(d) => (inToken ? r.valueAt(d) / unitPrice! : r.valueAt(d))}
            format={(v) => (inToken ? `${unitsFine(v)} ${only!.symbol}` : dollars(v))}
          />
        </div>
        <div className="mt-5 flex flex-col gap-1 text-[13px] text-muted">
          {Math.abs(effect) >= 0.5 && typed ? (
            <p>
              Your prices change the value by {dollars(effect)} at once. That is not part of the
              yield above.
            </p>
          ) : null}
          {r.swapCostUsd > 0 ? (
            <p>Swap and bridge costs you typed: {dollars(r.swapCostUsd)}, paid at the start.</p>
          ) : null}
          {s.boxes.some((b) => b.kind === 'convert' && b.cost === 0) ? (
            <p>A swap or bridge on the board has no cost typed in, so its cost is not counted.</p>
          ) : null}
          {r.rewardsUsd >= 1 ? (
            <p>
              Rewards the places state, not counted above: about {usd(r.rewardsUsd)} a year at
              today’s rates.
            </p>
          ) : null}
          {noRate ? (
            <p>
              {noRate === 1 ? 'One place has' : `${noRate} places have`} no rate in our data and
              count as 0%.
            </p>
          ) : null}
          <p>
            A projection, not a forecast: lending and borrowing rates change daily, and a large
            deposit or loan moves them. Network fees are not counted.
          </p>
        </div>
      </Card>

      {owed.length ? (
        <Card className="overflow-hidden">
          <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
            <CardHeader
              title="Loans"
              subtitle="Each loan is counted as its own position with its own collateral"
            />
          </div>
          <ul>
            {owed.map((l) => (
              <li
                key={l.boxId}
                className="grid grid-cols-1 gap-x-6 gap-y-2 border-t border-rule px-4 py-4 text-[14px] sm:grid-cols-[1fr_1.4fr] sm:px-5 lg:px-7"
              >
                <div className="min-w-0">
                  <Link
                    href={l.href}
                    target="_blank"
                    className="font-medium text-ink hover:underline"
                  >
                    {l.loan} on {l.venue}
                  </Link>
                  <p className="text-[13px] text-muted tabular-nums">
                    {dollars(l.debtUsd)} against {dollars(l.collateralUsd)} at {pct(l.borrowApy)}
                  </p>
                </div>
                <div className="min-w-0 tabular-nums">
                  <p className={l.buffer <= 0 ? 'text-down' : 'text-ink'}>
                    {l.buffer <= 0 ? liquidationText(l) : `Liquidation: ${liquidationText(l)}`}
                  </p>
                  <p className="text-[13px] text-muted">
                    LTV {pct(l.ltv, 1)} now, threshold {pct(l.liqLtv, 1)}
                    {l.liqDay !== null && l.buffer > 0
                      ? `. Interest alone reaches it on day ${l.liqDay} at these rates`
                      : ''}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Steps p={p} />
      <Prices p={p} />
    </>
  );
}

function Figure({
  label,
  value,
  note,
  big = false,
  text = false,
}: {
  label: string;
  value: string;
  note?: ReactNode;
  big?: boolean;
  text?: boolean;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd
        className={`mt-1 wrap-anywhere text-ink tabular-nums ${text ? '' : 'font-mono'} ${big ? 'text-[18px] sm:text-[20px]' : 'text-[15px]'}`}
      >
        {value}
      </dd>
      {note ? <dd className="mt-0.5 text-[12px] text-muted tabular-nums">{note}</dd> : null}
    </div>
  );
}

const TH = 'px-3 py-3 font-medium whitespace-nowrap';

/** Every counted box with the figures behind it: no rate without its source and date. */
function Steps({ p }: { p: Plan }) {
  const rows = p.r.order.map((id) => p.r.boxes.get(id)!).filter((b) => b.counted);
  if (!rows.length) return null;
  return (
    <Card className="overflow-hidden">
      <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
        <CardHeader
          title="Every step"
          subtitle="The amount, the rate used, and where the rate comes from"
        />
      </div>
      <div className="@container">
        <table className="w-full text-[14px]">
          <thead>
            <tr className="border-y border-rule bg-wash text-left text-[13px] text-muted">
              <th scope="col" className={`${TH} pl-4 sm:pl-5 lg:pl-7`}>
                Step
              </th>
              <th scope="col" className={`${TH} hidden text-right @min-[560px]:table-cell`}>
                Amount
              </th>
              <th scope="col" className={`${TH} text-right`}>
                Rate
              </th>
              <th scope="col" className={`${TH} hidden @min-[700px]:table-cell`}>
                Exit
              </th>
              <th
                scope="col"
                className={`${TH} hidden pr-4 sm:pr-5 lg:pr-7 @min-[860px]:table-cell`}
              >
                Source
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((st) => {
              const at = st.place ?? st.pair ?? st.loop;
              const product = !at ? st.token?.product : undefined;
              const href = at?.href ?? (product ? `/vaults/${product.slug}` : null);
              const title = titleOf(st.box, st, p.cat);
              const own = p.r.prices.open;
              const amount = `${units(st.out)} ${st.token?.symbol ?? ''}`;
              const worth = st.token ? usd(st.out * (own(st.token) ?? 0)) : '';
              const source = at
                ? `${at.source}, ${asOfLabel(at.asOf) || 'date not stated'}`
                : product
                  ? `Product data, ${asOfLabel(product.asOf) || 'date not stated'}`
                  : 'Your input';
              const exit =
                st.place?.exit?.label ??
                st.loop?.exit?.label ??
                (at && !st.pair ? 'Not stated' : '—');
              const rate =
                st.box.kind === 'borrow'
                  ? st.borrowApy
                  : st.box.kind === 'loop'
                    ? st.leverage * (st.apy ?? 0) - (st.leverage - 1) * (st.borrowApy ?? 0)
                    : st.apy;
              const typed =
                ('apy' in st.box && st.box.apy !== null) ||
                ('borrowApy' in st.box && st.box.borrowApy !== null);
              return (
                <tr key={st.box.id} className="border-b border-rule align-top last:border-0">
                  <td className="py-3 pr-3 pl-4 sm:pl-5 lg:pl-7">
                    <span className="flex min-w-0 items-start gap-3">
                      <Avatar text={initials(title)} src={logoOf(st)} tone="soft" size={28} />
                      <span className="min-w-0">
                        {href ? (
                          <Link
                            href={href}
                            target="_blank"
                            className="font-medium wrap-anywhere text-ink hover:underline"
                          >
                            {title}
                          </Link>
                        ) : (
                          <span className="font-medium wrap-anywhere text-ink">{title}</span>
                        )}
                        <span className="block text-[12px] text-muted">
                          {kindOf(st.box, p.s, p.cat)}
                          {st.token ? ` · ${chainLabel(st.token.chain)}` : ''}
                          <span className="tabular-nums @min-[560px]:hidden"> · {amount}</span>
                          {(st.place ?? st.loop) ? (
                            <span className="@min-[700px]:hidden"> · Exit: {exit}</span>
                          ) : null}
                        </span>
                        <span className="block text-[12px] text-faint @min-[860px]:hidden">
                          {source}
                        </span>
                      </span>
                    </span>
                  </td>
                  <td className="hidden px-3 py-3 text-right font-mono whitespace-nowrap tabular-nums @min-[560px]:table-cell">
                    {amount}
                    <span className="block font-sans text-[12px] text-muted">{worth}</span>
                  </td>
                  <td className="px-3 py-3 text-right font-mono whitespace-nowrap tabular-nums">
                    {rate === null || rate === undefined
                      ? '—'
                      : st.box.kind === 'borrow'
                        ? `−${pct(rate)}`
                        : pct(rate)}
                    <span className="block font-sans text-[12px] text-muted">
                      {typed
                        ? 'Your rate'
                        : st.box.kind === 'borrow'
                          ? 'Interest'
                          : st.box.kind === 'loop'
                            ? `Net at ${st.leverage.toFixed(2)}×`
                            : (st.place?.apyLabel ?? (product ? product.apyLabel : ''))}
                    </span>
                  </td>
                  <td className="hidden px-3 py-3 text-muted @min-[700px]:table-cell">{exit}</td>
                  <td className="hidden max-w-[280px] py-3 pr-4 pl-3 text-[13px] text-muted sm:pr-5 lg:pr-7 @min-[860px]:table-cell">
                    {source}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** Prices in use, with a field for "what if it moves": the plan is opened at ours, then the typed one holds. */
function Prices({ p }: { p: Plan }) {
  const used = new Map<string, Token>();
  for (const st of p.r.boxes.values()) if (st.token && st.counted) used.set(st.token.key, st.token);
  const list = [...used.values()];
  if (!list.length) return null;
  return (
    <Card className="overflow-hidden">
      <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
        <CardHeader
          title="Prices"
          subtitle="Type a price to see the plan if it moves there right after you open it. Empty means our price, held"
        />
      </div>
      <ul>
        {list.map((t) => (
          <li
            key={t.key}
            className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-rule px-4 py-3 sm:px-5 lg:px-7"
          >
            <span className="flex min-w-[200px] flex-1 items-center gap-3">
              <Avatar text={initials(t.symbol)} src={t.logo} tone="soft" size={28} />
              <span className="min-w-0 text-[14px] text-ink">
                {t.symbol}
                <span className="block text-[12px] text-muted tabular-nums">
                  {t.usd === null
                    ? `${chainLabel(t.chain)}. No price in our data`
                    : `${chainLabel(t.chain)} · ${price(t.usd)}, ${t.priceSource}, ${asOfLabel(t.priceAt) || 'date not stated'}`}
                </span>
              </span>
            </span>
            <span className="w-full sm:w-[220px]">
              <NumberField
                label={`Your price of ${t.symbol} in USD`}
                value={p.s.prices[t.key] ?? null}
                min={1e-9}
                max={1e12}
                empty
                suffix="USD"
                placeholder={t.usd === null ? 'Type a price' : `${Number(t.usd.toPrecision(6))}`}
                onChange={(v) => change((s) => setPrice(s, t.key, v), `price:${t.key}`)}
              />
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
