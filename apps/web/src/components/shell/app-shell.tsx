import { Suspense, type ReactNode } from 'react';
import { Footer } from '../footer';
import { SidebarNav } from '../nav-links';
import { Topbar } from '../topbar';
import { DataStatus, DataStatusFallback } from './data-status';
import { Logo } from './logo';
import { NavProgress } from './nav-progress';

/**
 * Graphite chrome around a light canvas: a sidebar from 1280px, a top bar, and the page on a
 * rounded sheet. Every page except the landing page sits in here.
 */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-chrome xl:grid xl:grid-cols-[240px_minmax(0,1fr)]">
      <Suspense fallback={null}>
        <NavProgress />
      </Suspense>
      <aside className="sticky top-0 hidden h-dvh flex-col gap-8 overflow-y-auto px-4 pb-6 xl:flex">
        <div className="flex h-16 shrink-0 items-center px-3">
          <Logo />
        </div>
        <Suspense fallback={null}>
          <SidebarNav />
        </Suspense>
        <div className="mt-auto shrink-0">
          <Suspense fallback={<DataStatusFallback />}>
            <DataStatus />
          </Suspense>
        </div>
      </aside>
      <div className="flex min-w-0 flex-col">
        <Topbar />
        <div className="flex flex-1 flex-col rounded-[24px] bg-canvas xl:rounded-l-[32px] xl:rounded-r-none">
          {/* The page always fills the first screen under the top bar (56px, 64px from lg), so the footer
              starts below the fold and cannot jump down when the content arrives. */}
          <main className="mx-auto min-h-[calc(100dvh-56px)] w-full max-w-[1440px] flex-1 px-4 py-6 min-[1500px]:px-10 sm:px-6 lg:min-h-[calc(100dvh-64px)] lg:px-8 lg:py-9">
            {children}
          </main>
        </div>
        {/* On graphite, under the page panel. */}
        {/* The compare bar (compare-toggle.tsx) sets --compare-bar while it floats at the bottom. */}
        <footer className="pb-[var(--compare-bar,0px)]">
          <Suspense
            fallback={
              <div className="h-[877px] min-[1400px]:h-[614px] sm:h-[847px] lg:h-[647px]" />
            }
          >
            <Footer />
          </Suspense>
        </footer>
      </div>
    </div>
  );
}
