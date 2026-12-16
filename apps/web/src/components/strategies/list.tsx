'use client';

import { ChevronRight, Copy, Link2, MoreHorizontal, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { BUTTON_PRIMARY } from '@/components/page-header';
import { Bone } from '@/components/skeleton';
import { StableLabel } from '@/components/stable-label';
import { asOfLabel, oldest } from '@/lib/as-of';
import type { Catalog } from '@/lib/strategy/catalog';
import { MAX_STRATEGIES } from '@/lib/strategy/codec';
import type { Result } from '@/lib/strategy/engine';
import type { Strategy } from '@/lib/strategy/model';
import { CompareTable } from './compare';
import { PLANS_COMPARED, LIST_FIGURES, readAt, runOf, startsWith } from './figures';
import { ICON_BUTTON, INPUT, SMALL_BUTTON } from './fields';
import { ListShell, LIST_COLUMNS, ROW_PAD } from './list-shell';
import { Sheet } from './sheet';
import { copyLink } from './share';
import * as store from './store';
import { openPlan } from './view';
import { Card, CardHeader } from '@/components/ui';

/** "3 Dec", with the year when it is not this one. */
export function changedOn(s: Strategy, now = new Date()): string | null {
  const at = s.updatedAt || s.createdAt;
  if (!at) return null;
  const d = new Date(at);
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

const steps = (n: number) => `${n} ${n === 1 ? 'step' : 'steps'}`;

/** Opens a plan from the list: Back comes back to the list. */
export function show(id: string) {
  store.openStrategy(id);
  openPlan(id, 'push');
}

export function newStrategy() {
  const s = store.blank();
  if (store.add(s)) openPlan(s.id, 'push');
}

/** Every plan of this browser, one row each; two or more ticked are set side by side. */
export function ListView({ list, cat }: { list: Strategy[]; cat: Catalog | null }) {
  const [ticked, setTicked] = useState<string[]>([]);
  const [managing, setManaging] = useState<string | null>(null);
  const shown = list.toSorted((a, b) => b.updatedAt - a.updatedAt);
  const live = ticked.filter((id) => list.some((s) => s.id === id));
  const full = live.length >= PLANS_COMPARED;
  const results = new Map<string, Result>(
    cat ? list.map((s) => [s.id, runOf(s, cat)] as const) : [],
  );
  const asOf = oldest(...[...results.values()].map(readAt));
  const side = shown.filter((s) => live.includes(s.id) && results.has(s.id));
  const managed = list.find((s) => s.id === managing) ?? null;
  return (
    <>
      <ListShell
        action={
          <button
            type="button"
            disabled={list.length >= MAX_STRATEGIES}
            onClick={newStrategy}
            className={`${BUTTON_PRIMARY} disabled:opacity-50`}
          >
            <Plus size={16} aria-hidden /> New strategy
          </button>
        }
        asOf={cat ? (asOf ? asOfLabel(asOf) : 'no read date') : null}
      >
        {shown.map((s) => (
          <Row
            key={s.id}
            s={s}
            r={results.get(s.id) ?? null}
            on={live.includes(s.id)}
            blocked={full && !live.includes(s.id)}
            onTick={() =>
              setTicked(live.includes(s.id) ? live.filter((i) => i !== s.id) : [...live, s.id])
            }
            onManage={() => setManaging(s.id)}
          />
        ))}
      </ListShell>
      {side.length >= 2 ? (
        <Card className="overflow-hidden">
          <div className="px-4 pt-5 pb-4 sm:px-5 lg:px-7 lg:pt-6">
            <CardHeader
              title="Side by side"
              subtitle={`${side.length} of your strategies, the same figures`}
            />
          </div>
          <CompareTable entries={side.map((s) => ({ s, r: results.get(s.id)! }))} />
        </Card>
      ) : null}
      {managed ? <Manage s={managed} onClose={() => setManaging(null)} /> : null}
    </>
  );
}

function Row({
  s,
  r,
  on,
  blocked,
  onTick,
  onManage,
}: {
  s: Strategy;
  r: Result | null;
  on: boolean;
  blocked: boolean;
  onTick: () => void;
  onManage: () => void;
}) {
  const changed = changedOn(s);
  const cell = (label: string, of: (r: Result) => string, w: string) => (
    <div className="min-w-0 @min-[860px]:text-right">
      <dt className="h-8 text-[12px] leading-4 text-muted @min-[560px]:h-4 @min-[860px]:sr-only">
        {label}
      </dt>
      <dd className="flex h-[21px] items-center text-[14px] text-ink tabular-nums @min-[860px]:justify-end">
        {r ? of(r) : <Bone className={`h-3.5 ${w}`} />}
      </dd>
    </div>
  );
  return (
    <li
      className={`plan-row grid grid-cols-[44px_minmax(0,1fr)_44px] content-start items-start gap-x-1 gap-y-1 border-t border-rule py-2 ${ROW_PAD} @min-[860px]:items-center ${LIST_COLUMNS}`}
    >
      <label className="flex size-11 cursor-pointer items-center justify-center @min-[860px]:row-auto">
        <input
          type="checkbox"
          checked={on}
          disabled={blocked}
          onChange={onTick}
          aria-label={`Compare ${s.name}`}
          className="size-5 accent-accent"
        />
      </label>
      <div className="min-w-0">
        <button
          type="button"
          onClick={() => show(s.id)}
          className="group flex h-11 w-full min-w-0 items-center gap-1 text-left text-[15px] font-medium text-ink"
        >
          <span className="truncate group-hover:underline">{s.name}</span>
          <ChevronRight size={14} aria-hidden className="shrink-0 text-muted @min-[860px]:hidden" />
        </button>
        <p className="-mt-1 flex h-[18px] gap-1.5 text-[13px] leading-[18px] text-muted">
          <span className="min-w-0 truncate">
            {startsWith(s) ? `Starts with ${startsWith(s)}` : 'No start money yet'}
          </span>
          <span className="shrink-0">
            · {steps(s.boxes.length)}
            {changed ? ` · ${changed}` : ''}
          </span>
        </p>
      </div>
      <dl className="col-span-2 col-start-2 row-start-2 grid grid-cols-[repeat(3,minmax(0,1fr))] gap-x-3 @min-[860px]:contents">
        {cell('Net APY', LIST_FIGURES.apy, 'w-12')}
        {cell('Earned in 365 days', LIST_FIGURES.earned365, 'w-14')}
        {cell('Nearest liquidation', LIST_FIGURES.nearest, 'w-16')}
      </dl>
      <span className="col-start-3 row-start-1 flex items-center justify-end gap-1 @min-[860px]:col-auto @min-[860px]:row-auto">
        <button
          type="button"
          onClick={() => show(s.id)}
          className={`${SMALL_BUTTON} @max-[859px]:hidden`}
        >
          Open
        </button>
        <button
          type="button"
          aria-label={`More for ${s.name}`}
          aria-haspopup="dialog"
          onClick={onManage}
          className={ICON_BUTTON}
        >
          <MoreHorizontal size={18} />
        </button>
      </span>
    </li>
  );
}

/** Rename, duplicate, copy the link, delete. Delete asks twice. */
function Manage({ s, onClose }: { s: Strategy; onClose: () => void }) {
  const [name, setName] = useState(s.name);
  const [sure, setSure] = useState(false);
  const [copied, setCopied] = useState(false);
  const full = store.useSaved()?.list.length ?? 0;
  return (
    <Sheet
      title={s.name}
      subtitle="Kept in this browser. A link carries a copy"
      onClose={onClose}
      narrow
    >
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6 sm:px-6">
        <label className="flex flex-col gap-1.5 text-[13px] text-muted">
          Name
          <input
            value={name}
            maxLength={80}
            onChange={(e) => {
              setName(e.target.value);
              store.rename(s.id, e.target.value);
            }}
            className={INPUT}
          />
        </label>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              show(s.id);
            }}
            className={SMALL_BUTTON}
          >
            Open
          </button>
          <button
            type="button"
            disabled={full >= MAX_STRATEGIES}
            onClick={() => {
              store.add(store.copyOf(s, `${s.name.slice(0, 73)} (copy)`));
              onClose();
            }}
            className={SMALL_BUTTON}
          >
            <Copy size={14} aria-hidden /> Duplicate
          </button>
          <button
            type="button"
            onClick={async () => {
              const ok = await copyLink(s);
              if (!ok) return;
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
            className={SMALL_BUTTON}
          >
            <Link2 size={14} aria-hidden />
            <StableLabel
              text={copied ? 'Copied' : 'Copy link'}
              all={['Copied', 'Copy link']}
              live
            />
          </button>
          <button
            type="button"
            onClick={() => {
              if (!sure) return setSure(true);
              store.removeStrategy(s.id);
              onClose();
            }}
            className={`${SMALL_BUTTON} ${sure ? 'text-down' : ''}`}
          >
            <Trash2 size={14} aria-hidden />
            <StableLabel
              text={sure ? 'Delete for good?' : 'Delete'}
              all={['Delete for good?', 'Delete']}
              live
            />
          </button>
        </div>
      </div>
    </Sheet>
  );
}
