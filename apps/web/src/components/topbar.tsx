import { Suspense } from 'react';
import { CommandPalette, SearchIconButton, SearchTrigger } from './command-palette';
import { MobileMenu } from './mobile-menu';
import { DataStatus, DataStatusFallback } from './shell/data-status';
import { Logo } from './shell/logo';

/**
 * The app's graphite top bar. From 1280px the logo and links live in the sidebar, so the bar only
 * holds search; below that it carries the menu button and the logo too.
 */
export function Topbar() {
  return (
    <header className="sticky top-0 z-30 bg-chrome">
      <div className="flex h-14 items-center gap-3 px-4 sm:px-6 lg:h-16 lg:px-8">
        <Suspense fallback={<div className="size-11 xl:hidden" />}>
          <MobileMenu
            status={
              <Suspense fallback={<DataStatusFallback />}>
                <DataStatus />
              </Suspense>
            }
          />
        </Suspense>
        <div className="xl:hidden">
          <Logo />
        </div>
        <div className="ml-auto hidden md:flex">
          <SearchTrigger />
        </div>
        <div className="ml-auto flex md:hidden">
          <SearchIconButton />
        </div>
        <CommandPalette />
      </div>
    </header>
  );
}
