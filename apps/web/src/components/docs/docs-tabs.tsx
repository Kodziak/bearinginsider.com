'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { DocsTab } from '@/lib/docs-flags';

/** Switch between the API, SDK, MCP and changelog pages. Wraps on phones, no sideways scroll. */
export function DocsTabs({ tabs }: { tabs: DocsTab[] }) {
  const pathname = usePathname();
  // /docs/api/changelog also sits under /docs/api: the longest matching href is the active one.
  const active = tabs
    .filter((t) => pathname === t.href || pathname.startsWith(`${t.href}/`))
    .toSorted((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav aria-label="Developer docs" className="mb-6 flex flex-wrap gap-1.5 sm:mb-8">
      <ul className="flex flex-wrap gap-1.5 rounded-[22px] bg-tile p-1 sm:rounded-full">
        {tabs.map((t) => {
          const on = t.href === active;
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-current={on ? 'page' : undefined}
                className={`inline-flex h-11 items-center rounded-full px-4 text-[14px] transition-colors duration-150 sm:h-9 ${
                  on
                    ? 'border border-rule bg-surface font-medium text-ink'
                    : 'border border-transparent text-muted hover:text-ink'
                }`}
              >
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
