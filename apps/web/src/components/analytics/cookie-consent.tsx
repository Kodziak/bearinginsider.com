import Link from 'next/link';
import { GA_ID } from '@/lib/analytics';

const BUTTON =
  'inline-flex min-h-11 flex-1 items-center justify-center rounded-lg border px-4 text-[16px] font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent md:text-[14px]';

/**
 * Cookie banner. It is in the HTML of every page and hidden until the inline script in <head>
 * (google-tag.tsx) finds no stored choice and marks <html data-consent="ask">, so a first visit
 * paints it with the page instead of seconds later, when the scripts have loaded. The same script
 * handles the buttons and the footer's "Cookie settings" (`data-consent-open`), so they work from
 * the first paint. Both buttons carry the same weight: refusing is as easy as accepting.
 */
export function CookieConsent() {
  if (!GA_ID) return null;
  return (
    <div
      role="region"
      aria-label="Cookie consent"
      className="consent-banner fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+12px)] z-50 flex-col gap-3 rounded-2xl border border-rule bg-surface p-4 shadow-[0_8px_32px_rgb(20_21_23/0.14)] md:inset-x-auto md:bottom-[calc(env(safe-area-inset-bottom)+24px)] md:left-6 md:w-[420px] md:p-5"
    >
      <p className="text-[16px] font-medium text-ink">Cookies</p>
      <p className="text-[14px] leading-relaxed text-muted">
        Essentials always work. We need your consent for visit statistics (Google Analytics). No ads
        and no tracking across sites.{' '}
        <Link
          href="/privacy"
          prefetch={false}
          className="text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink"
        >
          Details
        </Link>
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          data-consent-choice="denied"
          className={`${BUTTON} border-s3 bg-surface text-ink hover:bg-wash`}
        >
          Only essential
        </button>
        <button
          type="button"
          data-consent-choice="granted"
          className={`${BUTTON} border-ink bg-ink text-white hover:bg-ink/90`}
        >
          Accept
        </button>
      </div>
    </div>
  );
}
