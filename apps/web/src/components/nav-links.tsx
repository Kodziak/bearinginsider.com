'use client';

import {
  ArrowLeftRight,
  BookOpen,
  Bot,
  Braces,
  Building2,
  ChartCandlestick,
  Compass,
  Columns3,
  History,
  House,
  Lock,
  type LucideIcon,
  Repeat2,
  SquareStack,
  Star,
  TriangleAlert,
  Workflow,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCompareSelection } from './compare-toggle';
import { useWatchlist } from './watch-toggle';
import { API_PUBLIC, METHODOLOGY_PUBLIC } from '@/lib/site';
import { MCP_DOCS_ON } from '@/lib/docs-flags';
import { watchlistPath } from '@/lib/watchlist';

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

/** An item shown only while `when` is true, so a page behind a switch or data drops out cleanly. */
type MaybeItem = NavItem & { when?: boolean };
const shown = (items: MaybeItem[]): NavItem[] =>
  items.filter((i) => i.when !== false).map(({ href, label, icon }) => ({ href, label, icon }));

export const NAV_GROUPS: { label?: string; items: NavItem[] }[] = [
  {
    items: shown([
      { href: '/overview', label: 'Overview', icon: House },
      { href: '/routes', label: 'By asset', icon: Compass },
      { href: '/vaults', label: 'Vaults', icon: SquareStack },
      { href: '/markets', label: 'Markets', icon: ArrowLeftRight },
      { href: '/leveraged-yield', label: 'Leveraged yield', icon: Repeat2 },
      { href: '/fixed-rates', label: 'Fixed rates', icon: Lock },
      { href: '/equities', label: 'Equities', icon: ChartCandlestick },
    ]),
  },
  {
    label: 'Track',
    items: shown([
      { href: '/compare', label: 'Compare', icon: Columns3 },
      { href: '/strategies', label: 'Strategies', icon: Workflow },
      { href: '/watchlist', label: 'Watchlist', icon: Star },
      { href: '/changes', label: 'Changes', icon: History },
      { href: '/incidents', label: 'Incidents', icon: TriangleAlert },
      { href: '/providers', label: 'Providers', icon: Building2 },
      { href: '/methodology', label: 'Methodology', icon: BookOpen, when: METHODOLOGY_PUBLIC },
    ]),
  },
  ...(API_PUBLIC
    ? [
        {
          label: 'Developers',
          items: [
            { href: '/docs/api', label: 'API', icon: Braces },
            ...(MCP_DOCS_ON ? [{ href: '/docs/mcp', label: 'MCP server', icon: Bot }] : []),
          ],
        },
      ]
    : []),
];

export const NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

export function useIsActive() {
  const pathname = usePathname();
  return (href: string) => pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Where a link goes. The addresses of the watchlist and the comparison name the products saved in
 * this browser: without them the page would open empty and fill in afterwards.
 */
export function useNavHref() {
  const watched = useWatchlist();
  const compared = useCompareSelection();
  return (href: string) => {
    if (href === '/watchlist' && watched) return watchlistPath(watched);
    if (href === '/compare' && compared.length)
      return `/compare?slugs=${compared.map(encodeURIComponent).join(',')}`;
    return href;
  };
}

/** The app sidebar's links, on graphite. Active: a lifted row with a pine icon. */
export function SidebarNav() {
  const isActive = useIsActive();
  const hrefOf = useNavHref();
  return (
    <nav aria-label="Main" className="flex flex-col gap-6">
      {NAV_GROUPS.map((g) => (
        <div key={g.label ?? 'main'} className="flex flex-col gap-0.5">
          {g.label ? (
            <div className="px-3 pb-1.5 text-[12px] text-chrome-faint">{g.label}</div>
          ) : null}
          {g.items.map(({ href, label, icon: Icon }) => {
            const active = isActive(href);
            return (
              <Link
                key={href}
                href={hrefOf(href)}
                aria-current={active ? 'page' : undefined}
                className={`flex h-10 items-center gap-3 rounded-full px-3 text-[14px] transition-colors duration-150 ${
                  active
                    ? 'bg-white/[0.08] text-white'
                    : 'text-chrome-muted hover:bg-white/[0.04] hover:text-white'
                }`}
              >
                <Icon
                  size={17}
                  strokeWidth={1.75}
                  className={active ? 'text-accent-bright' : 'text-chrome-faint'}
                />
                {label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
