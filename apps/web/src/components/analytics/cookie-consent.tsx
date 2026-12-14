'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CONSENT_STORAGE_KEY, GA_ID, LOAD_GA_FN } from '@/lib/analytics';

type Choice = 'granted' | 'denied';

type Gtag = (command: string, action: string, params: Record<string, string>) => void;

function update(value: Choice) {
  const w = window as unknown as Record<string, unknown> & { gtag?: Gtag };
  // Granting loads gtag.js for the first time (basic consent mode: nothing is sent before this).
  if (value === 'granted' && typeof w[LOAD_GA_FN] === 'function') {
    (w[LOAD_GA_FN] as () => void)();
    return;
  }
  w.gtag?.('consent', 'update', { analytics_storage: value });
}

function clearGaCookies() {
  const host = location.hostname.replace(/^www\./, '');
  for (const cookie of document.cookie.split(';')) {
    const name = (cookie.split('=')[0] ?? '').trim();
    if (name.startsWith('_ga')) {
      document.cookie = `${name}=; Max-Age=0; path=/; domain=.${host}`;
      document.cookie = `${name}=; Max-Age=0; path=/`;
    }
  }
}

/**
 * Cookie banner. Nothing is sent to Google until "Accept": that loads gtag.js with
 * analytics_storage granted. Withdrawing sets it back to denied and deletes the _ga cookies. Both buttons carry the same weight: refusing is as easy as accepting. It reads
 * localStorage after mount so server and client markup match. Any element with `data-consent-open`
 * (the footer's "Cookie settings") reopens it.
 */
export function CookieConsent() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!GA_ID) return;
    // After mount, so server and client markup match. Deferred a tick: setState in the effect body
    // would be a cascading render.
    const timer = setTimeout(() => {
      try {
        const stored = localStorage.getItem(CONSENT_STORAGE_KEY);
        if (stored !== 'granted' && stored !== 'denied') setOpen(true);
      } catch {
        setOpen(true);
      }
    }, 0);
    const onClick = (event: MouseEvent) => {
      if (!(event.target as Element | null)?.closest?.('[data-consent-open]')) return;
      let wasGranted = false;
      try {
        wasGranted = localStorage.getItem(CONSENT_STORAGE_KEY) === 'granted';
        localStorage.removeItem(CONSENT_STORAGE_KEY);
      } catch {}
      if (wasGranted) {
        // Withdrawing consent: Google stops using cookies and the ones already set are removed.
        update('denied');
        clearGaCookies();
      }
      setOpen(true);
    };
    document.addEventListener('click', onClick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('click', onClick);
    };
  }, []);

  if (!GA_ID || !open) return null;

  const choose = (value: Choice) => {
    try {
      localStorage.setItem(CONSENT_STORAGE_KEY, value);
    } catch {}
    setOpen(false);
    update(value);
  };

  const button =
    'inline-flex min-h-11 flex-1 items-center justify-center rounded-lg border px-4 text-[16px] font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent md:text-[14px]';

  return (
    <div
      role="region"
      aria-label="Cookie consent"
      className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+12px)] z-50 flex flex-col gap-3 rounded-2xl border border-rule bg-surface p-4 shadow-[0_8px_32px_rgb(20_21_23/0.14)] md:inset-x-auto md:bottom-[calc(env(safe-area-inset-bottom)+24px)] md:left-6 md:w-[420px] md:p-5"
    >
      <p className="text-[16px] font-medium text-ink">Cookies</p>
      <p className="text-[14px] leading-relaxed text-muted">
        Essentials always work. We need your consent for visit statistics (Google Analytics). No ads
        and no tracking across sites.{' '}
        <Link
          href="/privacy"
          className="text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink"
        >
          Details
        </Link>
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => choose('denied')}
          className={`${button} border-s3 bg-surface text-ink hover:bg-wash`}
        >
          Only essential
        </button>
        <button
          type="button"
          onClick={() => choose('granted')}
          className={`${button} border-ink bg-ink text-white hover:bg-ink/90`}
        >
          Accept
        </button>
      </div>
    </div>
  );
}
