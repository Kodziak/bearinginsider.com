'use client';

import { Menu, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, type ReactNode } from 'react';
import { Logo } from './shell/logo';
import { NAV_GROUPS, NAV_ITEMS, useIsActive, useNavHref } from './nav-links';

/** Below 1280px: the sidebar's links in a graphite sheet, closed on every navigation. */
export function MobileMenu({ status }: { status?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();
  const isActive = useIsActive();
  const hrefOf = useNavHref();
  useEffect(() => {
    ref.current?.close();
  }, [pathname]);
  // The sheet's links are hidden until it opens, so Next has nothing to prefetch: on a slow phone a
  // tap then waits on the old page. Fetch the pages' loading states once this one has settled.
  const router = useRouter();
  useEffect(() => {
    if (!matchMedia('(max-width: 1279px)').matches) return;
    const t = setTimeout(() => {
      for (const { href } of NAV_ITEMS) router.prefetch(href);
    }, 2_000);
    return () => clearTimeout(t);
  }, [router]);
  return (
    <div className="flex items-center xl:hidden">
      <button
        type="button"
        aria-label="Open menu"
        onClick={() => ref.current?.showModal()}
        className="-ml-2 inline-flex size-11 items-center justify-center rounded-full text-white transition-transform duration-150 active:scale-[0.96]"
      >
        <Menu size={22} />
      </button>
      <dialog
        ref={ref}
        aria-label="Menu"
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
        className="motion-sheet mt-0 mr-auto ml-0 h-dvh max-h-dvh w-[min(320px,100vw)] max-w-none bg-chrome p-0 text-white backdrop:bg-black/50"
      >
        <div className="flex h-full flex-col pb-[env(safe-area-inset-bottom)]">
          <div className="flex h-14 shrink-0 items-center justify-between px-4">
            <Logo />
            <button
              type="button"
              aria-label="Close menu"
              onClick={() => ref.current?.close()}
              className="-mr-2 inline-flex size-11 items-center justify-center rounded-full text-chrome-muted hover:text-white"
            >
              <X size={20} />
            </button>
          </div>
          <nav aria-label="Main" className="flex flex-col gap-5 overflow-y-auto px-3 py-3">
            {NAV_GROUPS.map((g) => (
              <div key={g.label ?? 'main'} className="flex flex-col gap-0.5">
                {g.label ? (
                  <div className="px-3 pb-1 text-[13px] text-chrome-faint">{g.label}</div>
                ) : null}
                {g.items.map(({ href, label, icon: Icon }) => {
                  const active = isActive(href);
                  return (
                    <Link
                      key={href}
                      href={hrefOf(href)}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => ref.current?.close()}
                      className={`flex min-h-11 items-center gap-3 rounded-full px-3 text-[16px] transition-colors duration-150 ${
                        active ? 'bg-white/[0.08] text-white' : 'text-chrome-muted hover:text-white'
                      }`}
                    >
                      <Icon
                        size={18}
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
          {status ? <div className="mt-auto shrink-0 px-3 pb-4">{status}</div> : null}
        </div>
      </dialog>
    </div>
  );
}
