import Link from 'next/link';
import { Suspense } from 'react';
import { CommandPalette, SearchIconButton, SearchTrigger } from '@/components/command-palette';
import { MobileMenu } from '@/components/mobile-menu';
import { Logo } from '@/components/shell/logo';
import { API_PUBLIC } from '@/lib/site';

// The landing page keeps three doors; the full set of views lives in the app sidebar.
const LINKS = [
  { href: '/overview', label: 'Analytics' },
  { href: '/incidents', label: 'Incidents' },
  ...(API_PUBLIC ? [{ href: '/docs/api', label: 'API' }] : []),
];

/** Top nav of the graphite hero band. Three links and the way into the app; below 1280px the links fold into the menu sheet. */
export function LandingNav() {
  return (
    <header className="flex h-16 items-center gap-3 lg:h-[76px]">
      <Suspense fallback={<div className="size-11 xl:hidden" />}>
        <MobileMenu />
      </Suspense>
      <Logo />
      <nav aria-label="Main" className="mx-auto hidden items-center gap-1 xl:flex">
        {LINKS.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className="inline-flex h-11 items-center rounded-full px-3.5 text-[14px] text-chrome-muted transition-colors duration-150 hover:text-white"
          >
            {l.label}
          </Link>
        ))}
      </nav>
      <div className="ml-auto hidden md:flex xl:ml-0">
        <SearchTrigger />
      </div>
      <div className="ml-auto flex md:hidden">
        <SearchIconButton />
      </div>
      <Link
        href="/overview"
        className="hidden h-11 shrink-0 items-center rounded-full bg-white px-5 text-[14px] font-medium text-ink transition-transform duration-150 active:scale-[0.96] sm:inline-flex"
      >
        Open analytics
      </Link>
      <CommandPalette />
    </header>
  );
}
