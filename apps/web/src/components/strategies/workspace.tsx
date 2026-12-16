'use client';

import {
  ChevronDown,
  ChevronLeft,
  Copy,
  Link2,
  Plus,
  Redo2,
  Trash2,
  Undo2,
  Wand2,
  X,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { BUTTON_PRIMARY } from '@/components/page-header';
import {
  EXAMPLES_HEAD,
  ExamplesSkeleton,
  ListSkeleton,
  NoticeSkeleton,
  StrategiesSkeleton,
} from '@/components/skeletons/strategies';
import { Bone } from '@/components/skeleton';
import { StableLabel } from '@/components/stable-label';
import { Card, CardHeader } from '@/components/ui';
import type { Catalog } from '@/lib/strategy/catalog';
import { decodeLink, isPlanLink, MAX_STRATEGIES, type Saved } from '@/lib/strategy/codec';
import { withSeenPrices } from '@/lib/strategy/edit';
import { examples } from '@/lib/strategy/examples';
import { PLAN_GLOBAL } from '@/lib/strategy/link';
import type { Strategy, Token } from '@/lib/strategy/model';
import { ICON_BUTTON, INPUT, SMALL_BUTTON } from './fields';
import { Inspector } from './inspector';
import { PlacePicker, StartPicker } from './place-picker';
import { ListView } from './list';
import { Sheet } from './sheet';
import { Stack } from './stack';
import { copyLink } from './share';
import * as store from './store';
import { Summary } from './summary';
import { usePlan, type Plan } from './use-plan';
import { openCopy, openPlan, toList, useViewId } from './view';

/** Loaded only where it is shown: a phone gets the stacked list and never downloads the board. */
const Board = dynamic(() => import('./board'), {
  ssr: false,
  loading: () => <div role="status" aria-label="Loading the board" className="size-full bg-wash" />,
});

const WIDE = '(min-width: 768px)';
const watchWidth = (l: () => void) => {
  const m = matchMedia(WIDE);
  m.addEventListener('change', l);
  return () => m.removeEventListener('change', l);
};
const useWide = () =>
  useSyncExternalStore(
    watchWidth,
    () => matchMedia(WIDE).matches,
    () => true,
  );

export function Strategies() {
  const saved = store.useSaved();
  const catalog = store.useCatalog();
  const viewing = useViewId();
  const [notice, setNotice] = useState<string | null>(null);

  // A shared plan comes after the "#": it is copied into this browser's list, never over one of
  // the plans here, and the address is cleaned so a reload does not copy it again. A layout effect,
  // so the plan and the note about it are drawn together.
  useLayoutEffect(() => {
    const take = () => {
      const w = window as unknown as Record<string, unknown>;
      const kept = w[PLAN_GLOBAL];
      delete w[PLAN_GLOBAL];
      const hash = typeof kept === 'string' ? kept : window.location.hash;
      if (!isPlanLink(hash)) return;
      const s = decodeLink(hash);
      history.replaceState(null, '', window.location.pathname);
      if (!s)
        setNotice('This link does not hold a strategy we can read. It may have been cut off.');
      else {
        const copy = store.copyOf(s, s.name);
        if (!store.add(copy))
          setNotice(
            `This browser already keeps ${MAX_STRATEGIES} strategies. Delete one to open the link.`,
          );
        else {
          // On the board at once, with the list under it for Back; a reload stays in the copy.
          openCopy(copy.id);
          setNotice(
            `“${short(s.name)}” opened from a link as your own copy. The original does not change.`,
          );
        }
      }
    };
    take();
    window.addEventListener('hashchange', take);
    return () => window.removeEventListener('hashchange', take);
  }, []);

  if (catalog.status === 'failed')
    return (
      <Card className="p-4 sm:p-5 lg:p-7">
        <CardHeader title="The list of places did not load" />
        <p className="mt-2 text-[14px] text-muted">
          Your strategies are safe in this browser. Check the connection and try again.
        </p>
        <button type="button" onClick={catalog.retry} className={`${BUTTON_PRIMARY} mt-5`}>
          Try again
        </button>
      </Card>
    );
  const cat = catalog.status === 'ready' ? catalog.cat : null;
  const open = viewing ? (saved?.list.find((s) => s.id === viewing) ?? null) : null;
  return (
    <>
      {notice ? <Notice text={notice} onClose={() => setNotice(null)} /> : null}
      {saved || notice ? null : <NoticeSkeleton />}
      {open && cat ? <Workspace key={open.id} s={open} list={saved!.list} cat={cat} /> : null}
      {open && cat ? null : <FirstScreen saved={saved} cat={cat} viewing={viewing} />}
    </>
  );
}

/**
 * The page before a plan is on the board: the list of plans, the first-visit page, or the board's
 * placeholder. The server does not know which plans are saved here, so it sends all three; a script
 * in <head> (saved-lists-boot.tsx) has marked the page by then, and globals.css shows one.
 */
function FirstScreen({
  saved,
  cat,
  viewing,
}: {
  saved: Saved | null;
  cat: Catalog | null;
  viewing: string | null;
}) {
  if (saved && saved.list.length === 0) return <Begin cat={cat} />;
  const open = viewing ? (saved?.list.find((s) => s.id === viewing) ?? null) : null;
  if (saved && !open) return <Overview list={saved.list} cat={cat} />;
  return (
    <>
      <div className={`flex flex-col gap-6 ${saved ? '' : 'plan-saved'}`}>
        <StrategiesSkeleton boxes={open?.boxes.length} />
      </div>
      {saved ? null : (
        <div className="plan-list flex flex-col gap-6">
          <ListSkeleton />
          <ExamplesSkeleton />
        </div>
      )}
      {saved ? null : (
        <div className="plan-none flex flex-col gap-6">
          <Begin cat={cat} />
        </div>
      )}
    </>
  );
}

/** The list of the plans in this browser, and the examples under it. */
function Overview({ list, cat }: { list: Strategy[]; cat: Catalog | null }) {
  return (
    <>
      <ListView list={list} cat={cat} />
      {cat ? (
        <Card className="p-4 sm:p-5 lg:p-7">
          <CardHeader {...EXAMPLES_HEAD} />
          <Examples cat={cat} how="push" />
        </Card>
      ) : (
        <ExamplesSkeleton />
      )}
    </>
  );
}

/** The same first screen while the page itself is on its way (loading.tsx). */
export const StrategiesLoading = () => (
  <FirstScreen saved={store.useSaved()} cat={null} viewing={useViewId()} />
);

/** A name cut so the note fits the room kept for it (NoticeSkeleton): three lines on a phone. */
const short = (name: string) => (name.length > 28 ? `${name.slice(0, 27).trimEnd()}…` : name);

function Notice({ text, onClose }: { text: string; onClose: () => void }) {
  return (
    <div
      role="status"
      className="flex min-h-[81px] items-center justify-between gap-3 rounded-[20px] border border-rule bg-surface py-2 pr-2 pl-4 text-[14px] text-ink sm:min-h-[54px] sm:pl-5 lg:pl-7"
    >
      {text}
      <button type="button" aria-label="Dismiss" onClick={onClose} className={ICON_BUTTON}>
        <X size={16} />
      </button>
    </div>
  );
}

/** Creates an empty plan and puts the first money on it. */
function startWith(t: Token, amount: number) {
  const s = store.blank();
  if (!store.add(s)) return;
  openPlan(s.id, 'push');
  store.change((x) => ({
    ...x,
    boxes: [{ id: 'start', kind: 'start', label: t.symbol, token: t.key, amount, x: 0, y: 0 }],
  }));
}

/** The first visit: name what you hold, or open an example. */
function Begin({ cat }: { cat: Catalog | null }) {
  const [starting, setStarting] = useState(false);
  return (
    <>
      <Card className="p-4 sm:p-5 lg:p-7">
        <CardHeader title="Plan where money goes before you move it" />
        <p className="mt-2 max-w-[720px] text-[14px] text-muted">
          Put down what you hold, then send parts of it to vaults, lending markets, loans and loops.
          Each box shows its rate and what does not fit; the summary adds it all up. No wallet, no
          account: plans are saved only in this browser.
        </p>
        <button
          type="button"
          onClick={() => setStarting(true)}
          className={`${BUTTON_PRIMARY} mt-5`}
        >
          <Plus size={16} aria-hidden /> Start a strategy
        </button>
      </Card>
      {cat ? (
        <Card className="p-4 sm:p-5 lg:p-7">
          <CardHeader {...EXAMPLES_HEAD} />
          <Examples cat={cat} how="push" />
        </Card>
      ) : (
        <ExamplesSkeleton />
      )}
      {starting && cat ? (
        <StartPicker cat={cat} onPick={startWith} onClose={() => setStarting(false)} />
      ) : null}
      {starting && !cat ? (
        <Sheet
          title="Money you start with"
          subtitle="Loading the list of tokens"
          onClose={() => setStarting(false)}
        >
          <div aria-busy className="flex flex-col gap-3 px-4 pb-6 sm:px-6">
            {[0, 1, 2, 3, 4].map((i) => (
              <Bone key={i} className="h-11 w-full" />
            ))}
          </div>
        </Sheet>
      ) : null}
    </>
  );
}

function Examples({
  cat,
  how,
  onOpen,
}: {
  cat: Catalog;
  /** Another entry in the history (Back returns to where the example was chosen), or in place. */
  how: 'push' | 'replace';
  onOpen?: () => void;
}) {
  return (
    <ul className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
      {examples(cat).map((e) => (
        <li key={e.id}>
          <button
            type="button"
            onClick={() => {
              const s = e.build(Date.now());
              if (store.add(s)) openPlan(s.id, how);
              onOpen?.();
            }}
            className="flex h-full w-full flex-col gap-1 rounded-2xl bg-tile p-4 text-left transition-[background-color,scale] duration-150 hover:bg-rule active:scale-[0.98]"
          >
            <span className="text-[14px] font-medium text-ink">{e.title}</span>
            <span className="text-[13px] text-muted">{e.text}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Workspace({ s, list, cat }: { s: Strategy; list: Strategy[]; cat: Catalog }) {
  const p = usePlan(s, cat);
  const wide = useWide();
  const unsaved = store.useSaveFailed();

  useEffect(() => store.annotate((x) => withSeenPrices(x, cat)), [s, cat]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest('input, textarea, select, dialog, [contenteditable="true"]')) return;
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const from = p.placing ? p.r.boxes.get(p.placing.from) : undefined;
  return (
    <>
      <Card className="overflow-hidden">
        <Toolbar p={p} list={list} wide={wide} />
        {unsaved ? (
          <p className="border-t border-rule bg-stale-soft px-4 py-2.5 text-[13px] text-stale sm:px-5 lg:px-7">
            This browser refuses to store the plan. It will be gone when you leave; copy its link to
            keep it.
          </p>
        ) : null}
        {wide ? (
          <div className="grid border-t border-rule lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="relative h-[560px] bg-wash xl:h-[640px]">
              <Board p={p} />
              <MessageBar p={p} />
              {s.boxes.length ? null : (
                <div className="absolute inset-0 z-10 flex items-center justify-center">
                  <button
                    type="button"
                    onClick={() => p.setStarting(true)}
                    className={BUTTON_PRIMARY}
                  >
                    <Plus size={16} aria-hidden /> Add the money you start with
                  </button>
                </div>
              )}
            </div>
            <aside
              aria-label="Selected box"
              className="min-h-[220px] overflow-y-auto border-t border-rule p-4 sm:p-5 lg:h-[560px] lg:border-t-0 lg:border-l xl:h-[640px]"
            >
              {p.sel ? <Inspector p={p} /> : <Hints />}
            </aside>
          </div>
        ) : (
          <div className="flex flex-col gap-3 border-t border-rule bg-wash p-3">
            {s.boxes.length ? <Stack p={p} /> : null}
            <button
              type="button"
              onClick={() => p.setStarting(true)}
              className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-dashed border-s3 text-[14px] text-ink"
            >
              <Plus size={16} aria-hidden /> Add {s.boxes.length ? 'more ' : 'the '}start money
            </button>
          </div>
        )}
      </Card>

      {p.r.startUsd > 0 || p.r.starts.length ? <Summary p={p} list={list} /> : null}

      {!wide && p.sel ? (
        <Sheet title="Change this step" onClose={() => p.select(null)}>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6">
            {p.message ? <PhoneMessage p={p} /> : null}
            <Inspector p={p} />
          </div>
        </Sheet>
      ) : null}
      {p.starting ? (
        <StartPicker cat={cat} onPick={p.start} onClose={() => p.setStarting(false)} />
      ) : null}
      {p.placing && from?.token ? (
        <PlacePicker
          key={p.placing.from}
          cat={cat}
          token={from.token}
          amount={{ units: from.rest, usd: from.rest * (p.r.prices.open(from.token) ?? 0) }}
          from={from.place ?? null}
          onPick={p.place}
          onClose={() => p.setPlacing(null)}
        />
      ) : null}
    </>
  );
}

function Hints() {
  return (
    <div className="flex flex-col gap-3 text-[13px] text-muted">
      <h3 className="text-[16px] font-medium text-ink">How the board works</h3>
      <p>Choose a box or an arrow to change it here.</p>
      <p>
        Drag from the dot on a box’s right side to another box to send money there. Let go over
        empty board to see every place that takes it.
      </p>
      <p>
        A solid arrow moves money. A dashed one puts a deposit up as collateral, where it keeps
        earning.
      </p>
      <p>Delete removes what is selected. Ctrl or ⌘ + Z takes back a change.</p>
    </div>
  );
}

const MessageAction = ({ p }: { p: Plan }) =>
  p.message?.action ? (
    <button type="button" onClick={p.message.action.run} className={SMALL_BUTTON}>
      {p.message.action.label}
    </button>
  ) : null;

function MessageBar({ p }: { p: Plan }) {
  return (
    <div
      role="status"
      className="pointer-events-none absolute inset-x-3 top-3 z-10 flex justify-center"
    >
      {p.message ? (
        <div className="pointer-events-auto flex max-w-[640px] flex-wrap items-center gap-2 rounded-3xl border border-rule bg-surface py-2 pr-2 pl-4 text-[13px] text-ink shadow-[0_8px_24px_rgba(20,21,23,0.12)]">
          <span className="min-w-0 flex-1">{p.message.text}</span>
          <MessageAction p={p} />
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => p.say(null)}
            className={ICON_BUTTON}
          >
            <X size={16} />
          </button>
        </div>
      ) : null}
    </div>
  );
}

function PhoneMessage({ p }: { p: Plan }) {
  return (
    <div
      role="status"
      className="mb-4 flex flex-col items-start gap-2 rounded-2xl bg-tile p-3 text-[13px] text-ink"
    >
      {p.message!.text}
      <MessageAction p={p} />
    </div>
  );
}

function Toolbar({ p, list, wide }: { p: Plan; list: Strategy[]; wide: boolean }) {
  const { s, cat } = p;
  const [menu, setMenu] = useState(false);
  const [copied, setCopied] = useState(false);
  const share = async () => {
    if (!(await copyLink(s))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="flex flex-wrap items-center gap-2 px-4 py-3 sm:px-5 lg:px-7">
      <button
        type="button"
        aria-label="All strategies"
        onClick={toList}
        className={`${ICON_BUTTON} -ml-2 md:hidden`}
      >
        <ChevronLeft size={20} />
      </button>
      <button type="button" onClick={toList} className={`${SMALL_BUTTON} max-md:hidden`}>
        <ChevronLeft size={14} aria-hidden /> All strategies
      </button>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setMenu(true)}
        className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left md:flex-none"
      >
        <span className="max-w-[340px] truncate text-[17px] font-medium tracking-[-0.01em] text-ink">
          {s.name}
        </span>
        <ChevronDown size={16} className="shrink-0 text-muted" aria-hidden />
        <span className="sr-only">Change strategy or its name</span>
      </button>
      <span className="flex items-center md:ml-auto">
        <button
          type="button"
          aria-label="Undo"
          disabled={!store.canUndo(s.id)}
          onClick={store.undo}
          className={ICON_BUTTON}
        >
          <Undo2 size={17} />
        </button>
        <button
          type="button"
          aria-label="Redo"
          disabled={!store.canRedo(s.id)}
          onClick={store.redo}
          className={ICON_BUTTON}
        >
          <Redo2 size={17} />
        </button>
      </span>
      {wide ? (
        <>
          <button
            type="button"
            onClick={p.tidyUp}
            disabled={s.boxes.length < 2}
            className={SMALL_BUTTON}
          >
            <Wand2 size={14} aria-hidden /> Tidy up
          </button>
          <button type="button" onClick={() => p.setStarting(true)} className={SMALL_BUTTON}>
            <Plus size={14} aria-hidden /> Start money
          </button>
        </>
      ) : null}
      <button type="button" onClick={() => void share()} className={SMALL_BUTTON}>
        <Link2 size={14} aria-hidden />
        <StableLabel text={copied ? 'Copied' : 'Copy link'} all={['Copied', 'Copy link']} live />
      </button>
      {menu ? <Menu s={s} list={list} cat={cat} onClose={() => setMenu(false)} /> : null}
    </div>
  );
}

/** The plans of this browser: open, rename, duplicate, delete, start another. */
function Menu({
  s,
  list,
  cat,
  onClose,
}: {
  s: Strategy;
  list: Strategy[];
  cat: Catalog;
  onClose: () => void;
}) {
  const [name, setName] = useState(s.name);
  const [sure, setSure] = useState(false);
  const full = list.length >= MAX_STRATEGIES;
  return (
    <Sheet
      title="Your strategies"
      subtitle="Kept in this browser. A link carries a copy"
      onClose={onClose}
    >
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6 sm:px-6">
        <label className="flex flex-col gap-1.5 text-[13px] text-muted">
          Name of this one
          <input
            value={name}
            maxLength={80}
            onChange={(e) => {
              setName(e.target.value);
              const v = e.target.value.trim();
              if (v) store.change((x) => ({ ...x, name: v }), 'name');
            }}
            className={INPUT}
          />
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={full}
            onClick={() => {
              const copy = store.copyOf(s, `${s.name.slice(0, 73)} (copy)`);
              if (store.add(copy)) openPlan(copy.id, 'replace');
              onClose();
            }}
            className={SMALL_BUTTON}
          >
            <Copy size={14} aria-hidden /> Duplicate
          </button>
          <button
            type="button"
            onClick={() => {
              if (!sure) return setSure(true);
              store.removeStrategy(s.id);
              onClose();
              toList();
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
          <button
            type="button"
            disabled={full}
            onClick={() => {
              const blank = store.blank();
              if (store.add(blank)) openPlan(blank.id, 'replace');
              onClose();
            }}
            className={SMALL_BUTTON}
          >
            <Plus size={14} aria-hidden /> New strategy
          </button>
        </div>
        {list.length > 1 ? (
          <>
            <h3 className="mt-6 text-[13px] text-muted">Open another</h3>
            <ul className="mt-1 divide-y divide-rule border-y border-rule">
              {list
                .filter((x) => x.id !== s.id)
                .toSorted((a, b) => b.updatedAt - a.updatedAt)
                .map((x) => (
                  <li key={x.id}>
                    <button
                      type="button"
                      onClick={() => {
                        store.openStrategy(x.id);
                        openPlan(x.id, 'replace');
                        onClose();
                      }}
                      className="flex min-h-12 w-full items-center justify-between gap-3 py-2 text-left text-[14px] text-ink hover:underline"
                    >
                      <span className="min-w-0 truncate">{x.name}</span>
                      <span className="shrink-0 text-[12px] text-muted tabular-nums">
                        {x.boxes.length} {x.boxes.length === 1 ? 'box' : 'boxes'}
                      </span>
                    </button>
                  </li>
                ))}
            </ul>
          </>
        ) : null}
        <h3 className="mt-6 text-[13px] text-muted">
          Examples, not recommendations: the largest place of each kind, whatever its rate
        </h3>
        <Examples cat={cat} how="replace" onOpen={onClose} />
      </div>
    </Sheet>
  );
}
