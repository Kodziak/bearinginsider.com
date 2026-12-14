'use client';

import { Check, ChevronDown, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { initials } from '@/lib/format';
import { Avatar } from './ui';

export interface MenuOption {
  value: string;
  label: string;
  href: string;
  count: number;
  logo?: string | null;
}

/**
 * Optional click handler for every link in the menus (options, clear, reset). It may call
 * `e.preventDefault()` to apply the change in place instead of navigating; the links keep their
 * real hrefs for new tabs and for browsers without JavaScript.
 */
export type NavigateHandler = (e: MouseEvent<HTMLAnchorElement>, href: string) => void;

export interface Menu {
  key: string;
  label: string;
  /** Row that clears this filter. `null` for menus that always hold a value. */
  allLabel: string | null;
  clear: string | null;
  /** Value treated as "nothing chosen" for the trigger label. */
  defaultValue?: string;
  options: MenuOption[];
}

/**
 * One row of filter dropdowns. Only one menu is open at a time; opening another closes
 * the first. Escape, a click outside, or choosing an option closes it.
 */
export function FilterMenus({
  menus,
  selected,
  reset,
  onNavigate,
}: {
  menus: Menu[];
  selected: Record<string, string>;
  reset: string | null;
  onNavigate?: NavigateHandler;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(null);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      root.current?.querySelector<HTMLButtonElement>(`[data-trigger="${open}"]`)?.focus();
      setOpen(null);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={root} className="relative flex flex-wrap items-center gap-2 text-[13px]">
      {menus.map((m) => (
        <FilterMenu
          key={m.key}
          menu={m}
          value={selected[m.key] ?? ''}
          open={open === m.key}
          onToggle={() => setOpen((o) => (o === m.key ? null : m.key))}
          onClose={() => setOpen(null)}
          onNavigate={onNavigate}
        />
      ))}
      {reset ? (
        <Link
          href={reset}
          onClick={onNavigate ? (e) => onNavigate(e, reset) : undefined}
          className="ml-1 inline-flex h-11 items-center rounded-full px-3 text-muted transition-[color,background-color,border-color,translate,scale] duration-150 hover:text-ink active:scale-[0.96] lg:h-9"
        >
          Reset
        </Link>
      ) : null}
    </div>
  );
}

function FilterMenu({
  menu,
  value,
  open,
  onToggle,
  onClose,
  onNavigate,
}: {
  menu: Menu;
  value: string;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onNavigate?: NavigateHandler;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const current = menu.options.find((o) => o.value === value);
  const isSet = value !== (menu.defaultValue ?? '');
  const hasLogos = menu.options.some((x) => x.logo !== undefined);
  const id = `filter-${menu.key}`;

  useEffect(() => {
    if (open) panel.current?.querySelector<HTMLElement>('[data-current="true"], a')?.focus();
  }, [open]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...(panel.current?.querySelectorAll<HTMLElement>('a') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    const next =
      e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
    items[next]?.focus();
  };

  return (
    <div className="sm:relative">
      <div
        className={`inline-flex h-11 items-center rounded-full border transition-[border-color,background-color] duration-150 ease-out lg:h-9 ${
          isSet
            ? 'border-ink bg-ink text-white'
            : open
              ? 'border-s3 bg-surface text-ink'
              : 'border-rule bg-surface text-ink hover:border-s3'
        }`}
      >
        <button
          type="button"
          data-trigger={menu.key}
          aria-expanded={open}
          aria-controls={id}
          onClick={onToggle}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' && !open) {
              e.preventDefault();
              onToggle();
            }
          }}
          className={`inline-flex h-full items-center gap-1.5 rounded-full pl-3.5 outline-offset-2 focus-visible:outline-2 focus-visible:outline-muted ${
            isSet && menu.clear ? 'pr-1.5' : 'pr-3'
          }`}
        >
          <span className={isSet ? 'text-white/65' : 'text-muted'}>{menu.label}</span>
          {current && hasLogos && isSet ? (
            <Avatar text={initials(current.label)} src={current.logo} size={20} tone="soft" />
          ) : null}
          <span>{isSet && current ? current.label : menu.allLabel ? 'all' : current?.label}</span>
          {isSet && menu.clear ? null : (
            <ChevronDown
              size={14}
              className={`text-faint transition-transform duration-150 ease-out ${open ? 'rotate-180' : ''}`}
            />
          )}
        </button>
        {isSet && menu.clear ? (
          <Link
            href={menu.clear}
            onClick={onNavigate ? (e) => onNavigate(e, menu.clear!) : undefined}
            aria-label={`Clear ${menu.label} filter`}
            className="mr-1.5 inline-flex size-7 items-center justify-center rounded-full text-white/80 transition-colors duration-150 hover:bg-white/15 hover:text-white"
          >
            <X size={14} aria-hidden />
          </Link>
        ) : null}
      </div>
      {open ? (
        <div
          ref={panel}
          id={id}
          role="menu"
          onKeyDown={onKeyDown}
          className="absolute inset-x-0 top-[calc(100%+6px)] z-20 max-h-[360px] min-w-56 origin-top-left overflow-y-auto rounded-2xl border border-rule bg-surface py-1.5 shadow-[0_8px_24px_rgb(20_21_23/0.12),0_1px_3px_rgb(20_21_23/0.08)] transition-[opacity,translate,scale] duration-[160ms] ease-enter sm:inset-x-auto sm:left-0 starting:scale-[0.97] starting:opacity-0"
        >
          {menu.allLabel && menu.clear ? (
            <Row
              href={menu.clear}
              label={menu.allLabel}
              selected={!isSet}
              onPick={onClose}
              onNavigate={onNavigate}
            />
          ) : null}
          {menu.allLabel ? <div className="my-1 border-t border-rule" /> : null}
          {menu.options.map((o) => (
            <Row
              key={o.value}
              href={o.href}
              label={o.label}
              count={o.count}
              logo={o.logo}
              hasLogos={hasLogos}
              selected={o.value === value}
              onPick={onClose}
              onNavigate={onNavigate}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Row({
  href,
  label,
  count,
  logo,
  hasLogos,
  selected,
  onPick,
  onNavigate,
}: {
  href: string;
  label: string;
  count?: number;
  logo?: string | null;
  hasLogos?: boolean;
  selected: boolean;
  onPick: () => void;
  onNavigate?: NavigateHandler;
}) {
  const empty = count === 0 && !selected;
  const body = (
    <>
      <Check size={14} className={`shrink-0 text-accent ${selected ? '' : 'invisible'}`} />
      {hasLogos ? <Avatar text={initials(label)} src={logo} size={20} tone="soft" /> : null}
      <span className="flex-1 truncate">{label}</span>
      {count !== undefined ? (
        <span className="font-mono text-[12px] text-faint tabular-nums">{count}</span>
      ) : null}
    </>
  );
  const cls = 'flex h-11 items-center gap-2.5 px-4 lg:h-9 text-[13px] outline-none';
  if (empty) {
    return (
      <span role="menuitem" aria-disabled className={`${cls} text-faint`}>
        {body}
      </span>
    );
  }
  return (
    <Link
      href={href}
      role="menuitemradio"
      aria-checked={selected}
      data-current={selected}
      onClick={(e) => {
        onNavigate?.(e, href);
        onPick();
      }}
      className={`${cls} text-ink transition-colors duration-100 hover:bg-wash focus-visible:bg-wash`}
    >
      {body}
    </Link>
  );
}
