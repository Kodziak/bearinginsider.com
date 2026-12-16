'use client';

import { Copy, ExternalLink, Minus, Plus, Trash2, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { asOfLabel } from '@/lib/as-of';
import { date, pct, usd } from '@/lib/format';
import * as edit from '@/lib/strategy/edit';
import type { BoxState } from '@/lib/strategy/engine';
import { MAX_REPEATS, type Box, type Seen } from '@/lib/strategy/model';
import { AmountEditor } from './amount-editor';
import { NextStep } from './box-card';
import { Fact, Field, ICON_BUTTON, INPUT, NumberField, SMALL_BUTTON } from './fields';
import { Sheet } from './sheet';
import { change } from './store';
import { kindOf, liquidationText, onChain, price, titleOf, units } from './text';
import { TokenPicker } from './token-picker';
import { nameOf, type Plan } from './use-plan';

/** Everything about the chosen box or arrow: the board's side panel and the phone's sheet. */
export function Inspector({ p }: { p: Plan }) {
  if (p.sel?.type === 'arrow') {
    const arrow = p.s.arrows.find((a) => a.id === p.sel!.id);
    if (!arrow) return null;
    const st = p.r.arrows.get(arrow.id);
    return (
      <div className="flex flex-col gap-4">
        <Head
          kind={st?.pledge ? 'Collateral' : 'Flow of money'}
          title={`${nameOf(p, arrow.from)} to ${nameOf(p, arrow.to)}`}
        />
        <AmountEditor p={p} arrow={arrow} />
        <p className="text-[13px] text-muted tabular-nums">
          {units(st?.units ?? 0)} {st?.token?.symbol}, {usd(st?.usd ?? 0)}.{' '}
          {st?.pledge ? 'It stays where it is and backs the loan.' : ''}
        </p>
        <button
          type="button"
          onClick={() => p.removeAll([arrow.id])}
          className={`${SMALL_BUTTON} self-start`}
        >
          <Trash2 size={14} aria-hidden /> Remove arrow
        </button>
      </div>
    );
  }
  const box = p.sel ? p.s.boxes.find((b) => b.id === p.sel!.id) : undefined;
  if (!box) return null;
  // Keyed, so half-typed text never moves from one box to the next.
  return <BoxPanel key={box.id} p={p} box={box} />;
}

function Head({ kind, title }: { kind: string; title: string }) {
  return (
    <div>
      <p className="text-[13px] text-muted">{kind}</p>
      <h3 className="text-[16px] leading-snug font-medium wrap-anywhere text-ink">{title}</h3>
    </div>
  );
}

function BoxPanel({ p, box }: { p: Plan; box: Box }) {
  const st = p.r.boxes.get(box.id);
  const set = (patch: Partial<Box>, step: string) =>
    change((s) => edit.patchBox(s, box.id, patch), `${step}:${box.id}`);
  const into = p.s.arrows.filter((a) => a.to === box.id);
  const sources = edit.sourcesFor(p.s, p.cat, box.id);
  const href = st?.place?.href ?? st?.pair?.href ?? st?.loop?.href;
  return (
    <div className="flex flex-col gap-5">
      <Head kind={kindOf(box, p.s, p.cat)} title={titleOf(box, st, p.cat)} />
      {st?.issues.length ? (
        <ul className="flex flex-col gap-1.5 rounded-2xl bg-stale-soft p-3 text-[13px] text-stale">
          {st.issues.map((i) => (
            <li key={i.text} className="flex gap-2">
              <TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden />
              {i.text}.
            </li>
          ))}
        </ul>
      ) : null}

      {box.kind === 'start' ? <StartFields p={p} box={box} set={set} /> : null}
      {box.kind === 'convert' ? <ConvertFields p={p} box={box} set={set} /> : null}
      {box.kind === 'deposit' && st?.place ? (
        <RateField
          label="APY used"
          stated={st.place.apy}
          statedAs={st.place.apyLabel}
          value={box.apy}
          seen={box.seen}
          seenRate={box.seen?.apy ?? null}
          onChange={(apy) => set({ apy }, 'apy')}
        />
      ) : null}
      {box.kind === 'borrow' && st?.pair ? (
        <>
          <LtvField
            label="Borrow, as a share of the collateral"
            value={box.ltv}
            max={st.pair.maxLtv}
            onChange={(ltv) => set({ ltv }, 'ltv')}
          />
          <RateField
            label="Interest used"
            stated={st.pair.borrowApy}
            statedAs="spot"
            value={box.borrowApy}
            seen={box.seen}
            seenRate={box.seen?.borrowApy ?? null}
            onChange={(borrowApy) => set({ borrowApy }, 'borrow')}
          />
        </>
      ) : null}
      {box.kind === 'loop' && st?.loop ? (
        <>
          <Field
            label="Times the borrowed money is deposited again"
            hint={`${st.leverage.toFixed(2)}× your money in the product`}
          >
            <span className="flex items-center gap-2">
              <button
                type="button"
                aria-label="One repeat fewer"
                disabled={box.repeats <= 1}
                onClick={() => set({ repeats: box.repeats - 1 }, 'repeats')}
                className={`${ICON_BUTTON} border border-rule`}
              >
                <Minus size={16} />
              </button>
              <span className="w-10 text-center font-mono text-[15px] text-ink tabular-nums">
                {box.repeats}
              </span>
              <button
                type="button"
                aria-label="One repeat more"
                disabled={box.repeats >= MAX_REPEATS}
                onClick={() => set({ repeats: box.repeats + 1 }, 'repeats')}
                className={`${ICON_BUTTON} border border-rule`}
              >
                <Plus size={16} />
              </button>
            </span>
          </Field>
          <LtvField
            label="Borrowed each time, share of the collateral"
            value={box.ltv}
            max={st.loop.maxLtv}
            onChange={(ltv) => set({ ltv }, 'ltv')}
          />
          <RateField
            label="APY of the product"
            stated={st.loop.collateralApy}
            statedAs={null}
            value={box.apy}
            seen={box.seen}
            seenRate={box.seen?.apy ?? null}
            onChange={(apy) => set({ apy }, 'apy')}
          />
          <RateField
            label="Interest used"
            stated={st.loop.borrowApy}
            statedAs="the higher of now and the stored average"
            value={box.borrowApy}
            seen={null}
            seenRate={null}
            onChange={(borrowApy) => set({ borrowApy }, 'borrow')}
          />
        </>
      ) : null}

      {box.kind === 'start' ? null : (
        <div className="flex flex-col gap-3">
          <h4 className="text-[13px] text-muted">Money in</h4>
          {into.map((a) => (
            <div key={a.id} className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2 text-[13px] text-ink">
                <span className="min-w-0 truncate">From {nameOf(p, a.from)}</span>
                <button
                  type="button"
                  aria-label={`Remove the arrow from ${nameOf(p, a.from)}`}
                  onClick={() => p.removeAll([a.id])}
                  className={ICON_BUTTON}
                >
                  <Trash2 size={15} />
                </button>
              </div>
              <AmountEditor p={p} arrow={a} />
            </div>
          ))}
          {sources.length ? (
            <select
              aria-label="Add money from another box"
              value=""
              onChange={(e) => e.target.value && p.connect(e.target.value, box.id)}
              className={INPUT}
            >
              <option value="">
                {into.length ? 'Add another source' : 'Choose where money comes from'}
              </option>
              {sources.map((x) => (
                <option key={x.box.id} value={x.box.id}>
                  {nameOf(p, x.box.id)}
                  {x.via ? ` (through a swap to ${x.via.symbol})` : ''}
                </option>
              ))}
            </select>
          ) : into.length ? null : (
            <p className="text-[13px] text-muted">
              No box on the board puts out what this one takes
              {st?.token && box.kind !== 'convert' ? ` (${onChain(takes(p, box, st)!)})` : ''}.
            </p>
          )}
        </div>
      )}

      <NextStep p={p} id={box.id} className="min-h-11 self-start md:min-h-9" />
      <Facts p={p} box={box} st={st} />

      <div className="flex flex-wrap gap-2">
        {href ? (
          <Link href={href} target="_blank" className={SMALL_BUTTON}>
            <ExternalLink size={14} aria-hidden /> Open its page
          </Link>
        ) : null}
        <button type="button" onClick={() => p.duplicate(box.id)} className={SMALL_BUTTON}>
          <Copy size={14} aria-hidden /> Duplicate
        </button>
        <button type="button" onClick={() => p.removeAll([box.id])} className={SMALL_BUTTON}>
          <Trash2 size={14} aria-hidden /> Delete
        </button>
      </div>
    </div>
  );
}

const takes = (p: Plan, box: Box, st: BoxState) =>
  box.kind === 'borrow' ? (p.cat.tokens.get(st.pair?.collateral ?? '') ?? st.token) : st.token;

type Set = (patch: Partial<Box>, step: string) => void;

function StartFields({ p, box, set }: { p: Plan; box: Extract<Box, { kind: 'start' }>; set: Set }) {
  const [open, setOpen] = useState(false);
  const t = p.cat.tokens.get(box.token);
  return (
    <>
      <Field label="Amount">
        <NumberField
          label={`Amount of ${t?.symbol ?? box.label}`}
          value={box.amount}
          max={1e12}
          suffix={t?.symbol ?? box.label}
          onChange={(v) => v !== null && set({ amount: v }, 'amount')}
        />
      </Field>
      <Field label="Token">
        <button type="button" onClick={() => setOpen(true)} className={`${INPUT} text-left`}>
          {t ? onChain(t) : box.label}
        </button>
      </Field>
      {open ? (
        <Sheet title="Token you start with" onClose={() => setOpen(false)}>
          <TokenPicker
            cat={p.cat}
            without={box.token}
            onPick={(x) => {
              set({ token: x.key, label: x.symbol }, 'token');
              setOpen(false);
            }}
          />
        </Sheet>
      ) : null}
    </>
  );
}

function ConvertFields({
  p,
  box,
  set,
}: {
  p: Plan;
  box: Extract<Box, { kind: 'convert' }>;
  set: Set;
}) {
  const [open, setOpen] = useState(false);
  const t = p.cat.tokens.get(box.token);
  return (
    <>
      <Field label="What comes out">
        <button type="button" onClick={() => setOpen(true)} className={`${INPUT} text-left`}>
          {t ? onChain(t) : box.label}
        </button>
      </Field>
      <Field
        label="Cost of the swap or bridge"
        hint={
          box.cost > 0
            ? 'Taken off the amount that comes out.'
            : 'We hold no swap or bridge quotes. At 0% the cost is not counted.'
        }
      >
        <NumberField
          label="Cost in percent"
          value={box.cost * 100}
          digits={4}
          max={100}
          suffix="%"
          onChange={(v) => v !== null && set({ cost: v / 100 }, 'cost')}
        />
      </Field>
      {open ? (
        <Sheet title="What comes out" onClose={() => setOpen(false)}>
          <TokenPicker
            cat={p.cat}
            without={box.token}
            onPick={(x) => {
              set({ token: x.key, label: x.symbol }, 'token');
              setOpen(false);
            }}
          />
        </Sheet>
      ) : null}
    </>
  );
}

function LtvField({
  label,
  value,
  max,
  onChange,
}: {
  label: string;
  value: number;
  max: number;
  onChange: (v: number) => void;
}) {
  return (
    <Field label={label} hint={`The market allows up to ${pct(max, 1)}`}>
      <span className="flex items-center gap-3">
        <input
          type="range"
          aria-label={label}
          min={0}
          max={max}
          step={0.005}
          value={Math.min(value, max)}
          onChange={(e) => onChange(Number(e.target.value))}
          className="h-11 min-w-0 flex-1 accent-ink md:h-9"
        />
        <span className="w-[104px] shrink-0">
          <NumberField
            label={`${label}, percent`}
            value={value * 100}
            digits={2}
            max={Math.round(max * 10_000) / 100}
            suffix="%"
            onChange={(v) => v !== null && onChange(v / 100)}
          />
        </span>
      </span>
    </Field>
  );
}

/** The stated rate, replaceable by the reader's own; clearing the field brings the stated one back. */
function RateField({
  label,
  stated,
  statedAs,
  value,
  seen,
  seenRate,
  onChange,
}: {
  label: string;
  stated: number | null;
  statedAs: string | null;
  value: number | null;
  seen: Seen | null;
  seenRate: number | null;
  onChange: (v: number | null) => void;
}) {
  const now =
    stated === null
      ? 'No rate in our data'
      : `Stated ${pct(stated)}${statedAs ? ` (${statedAs})` : ''}`;
  const then =
    seen && seenRate !== null && stated !== null && Math.abs(seenRate - stated) >= 0.00005
      ? `. ${pct(seenRate)} when you added it on ${date(seen.at, { year: undefined })}`
      : '';
  return (
    <Field label={label} hint={`${now}${then}`}>
      <NumberField
        label={`${label}, percent`}
        value={value === null ? null : value * 100}
        digits={4}
        max={1000}
        empty
        suffix="%"
        placeholder={stated === null ? 'Type a rate' : `${(stated * 100).toFixed(2)} as stated`}
        onChange={(v) => onChange(v === null ? null : v / 100)}
      />
    </Field>
  );
}

function Facts({ p, box, st }: { p: Plan; box: Box; st: BoxState | undefined }) {
  if (!st) return null;
  const loan = p.r.loans.find((l) => l.boxId === box.id);
  const at = st.place ?? st.pair ?? st.loop;
  const { place, pair, token } = st;
  return (
    <dl className="divide-y divide-rule border-y border-rule">
      {loan ? (
        <>
          <Fact label="Owed">
            {units(st.debtUnits)} {loan.loan}
          </Fact>
          <Fact label="LTV now">
            {pct(loan.ltv, 1)}, liquidation at {pct(loan.liqLtv, 1)}
          </Fact>
          <Fact label="Liquidation">{liquidationText(loan)}</Fact>
        </>
      ) : null}
      {pair ? (
        <>
          <Fact label="Left to borrow">{usd(pair.availableUsd)}</Fact>
          {pair.supplyApy > 0 ? (
            <Fact label="Paid on the collateral">{pct(pair.supplyApy)} APY, spot</Fact>
          ) : null}
          {pair.eMode ? <Fact label="E-mode">{pair.eMode}</Fact> : null}
        </>
      ) : null}
      {place ? (
        <>
          {place.roomUsd === null ? null : (
            <Fact label={place.roomLabel ?? 'Room'}>{usd(place.roomUsd)}</Fact>
          )}
          <Fact label="Exit">{place.exit?.label ?? 'Not stated'}</Fact>
          {place.access ? <Fact label="Access">{place.access}</Fact> : null}
          {place.rewardsApr ? (
            <Fact label="Rewards, not counted">{pct(place.rewardsApr)} APR</Fact>
          ) : null}
        </>
      ) : null}
      {st.loop ? (
        <>
          <Fact label="Left to borrow">{usd(st.loop.availableUsd)}</Fact>
          <Fact label="Exit">{st.loop.exit?.label ?? 'Not stated'}</Fact>
        </>
      ) : null}
      {at ? (
        <Fact label="Source">
          {at.source}, as of {asOfLabel(at.asOf) || 'date not stated'}
        </Fact>
      ) : null}
      {token?.usd != null ? (
        <Fact label={`Price of ${token.symbol}`}>
          {price(token.usd)} ({token.priceSource}, {asOfLabel(token.priceAt) || 'date not stated'})
        </Fact>
      ) : null}
    </dl>
  );
}
