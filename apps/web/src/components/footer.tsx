import { ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import { GA_ID } from '@/lib/analytics';
import { getUniverse } from '@/lib/data';
import { listedOf } from '@/lib/overview';
import { API_PUBLIC, COMPANY, METHODOLOGY_PUBLIC, X_URL } from '@/lib/site';
import { Logo } from './shell/logo';

const LINK = 'transition-colors duration-150 hover:text-white';

const GROUPS = [
  {
    label: 'Explore',
    // Same sections and order as the app sidebar (components/nav-links.tsx).
    links: [
      ['/overview', 'Overview'],
      ['/vaults', 'Vaults'],
      ['/markets', 'Markets'],
      ['/leveraged-yield', 'Leveraged yield'],
      ['/fixed-rates', 'Fixed rates'],
      ['/equities', 'Equities'],
    ],
  },
  {
    label: 'Track',
    links: [
      ['/compare', 'Compare'],
      ['/strategies', 'Strategies'],
      ['/changes', 'Changes'],
      ['/incidents', 'Incidents'],
      ['/providers', 'Providers'],
    ],
  },
  {
    label: 'Data',
    links: [
      ...(METHODOLOGY_PUBLIC ? ([['/methodology', 'Methodology']] as const) : []),
      ['/vaults.csv', 'Vaults CSV'],
      ['/llms.txt', 'llms.txt'],
      ['/changes/feed.xml', 'RSS'],
      ...(API_PUBLIC ? ([['/docs/api', 'Developers']] as const) : []),
    ],
  },
] as const;

/** The heading the compass marker sits on. Decoration, not data. */
const HEADING = 126;

/** Poland's flag, white over red, as a small rounded tile. */
function Flag() {
  return (
    <span
      aria-hidden
      className="flex h-[13px] w-[18px] shrink-0 flex-col overflow-hidden rounded-[2px] outline-1 -outline-offset-1 outline-white/20"
    >
      <span className="flex-1 bg-white" />
      <span className="flex-1 bg-[#dc143c]" />
    </span>
  );
}

/**
 * A compass rule, 0° to 360°: a tick every 5°, a labelled one every 45°, and a pine marker at the
 * heading. It sweeps in left to right with the rest of the load motion.
 */
function CompassRule() {
  const ticks = Array.from({ length: 73 }, (_, i) => i * 5);
  const pct = (deg: number) => `${(deg / 360) * 100}%`;
  return (
    <div aria-hidden className="relative h-16 select-none">
      <div className="anim-sweep absolute inset-0">
        <span className="absolute inset-x-0 top-10 h-px bg-white/20" />
        {ticks.map((d) => {
          const major = d % 45 === 0;
          return (
            <span
              key={d}
              className={`absolute w-px ${major ? 'top-7 h-3 bg-white/40' : 'top-[34px] h-1.5 bg-white/15'}`}
              style={{ left: pct(d) }}
            />
          );
        })}
        {ticks
          .filter((d) => d % 45 === 0)
          .map((d) => (
            <span
              key={d}
              className={`absolute top-1.5 font-mono text-[11px] text-chrome-faint ${
                d % 90 ? 'hidden sm:block' : ''
              } ${d === 0 ? '' : d === 360 ? '-translate-x-full' : '-translate-x-1/2'}`}
              style={{ left: pct(d) }}
            >
              {d}°
            </span>
          ))}
      </div>
      <div
        className="anim-pop absolute top-[35px]"
        style={{
          left: pct(HEADING),
          ['--at' as string]: `${150 + Math.round((900 * HEADING) / 360)}ms`,
        }}
      >
        <span className="absolute -left-[5.5px] size-[11px] rounded-full bg-accent-bright" />
        <span className="absolute top-2.5 left-3 font-mono text-[11px] whitespace-nowrap text-accent-bright">
          bearing {HEADING}° · you are here
        </span>
      </div>
    </div>
  );
}

/**
 * The site footer, on graphite under the page: the tagline with the three main destinations, a
 * compass rule, the rest of the site in one line, and the operator. Data freshness lives only in the shell's
 * data-status widget.
 */
export async function Footer() {
  const u = await getUniverse();
  const listed = listedOf(u).length;
  const year = new Date(u.now).getUTCFullYear();
  const primary = [
    ['/overview', 'Overview', 'The market at a glance'],
    ['/vaults', 'Vaults', `${listed} products, sorted by TVL`],
    ['/compare', 'Compare', 'Up to four, side by side'],
  ] as const;

  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 pt-16 pb-[max(28px,env(safe-area-inset-bottom))] text-[14px] text-chrome-muted min-[1500px]:px-10 sm:px-6 lg:px-8 lg:pt-24">
      <div className="flex flex-col gap-10 pb-6 lg:flex-row lg:items-end lg:justify-between lg:pb-10">
        <p className="text-[48px] leading-none font-medium tracking-[-0.035em] text-white sm:text-[64px] lg:text-[76px]">
          Every yield,
          <br />
          with its source.
        </p>
        <nav aria-label="Main sections" className="w-full lg:w-[360px]">
          <ul>
            {primary.map(([href, label, hint]) => (
              <li key={href} className="border-t border-chrome-rule">
                <Link href={href} className="group flex items-center justify-between gap-4 py-4">
                  <span>
                    <span className="block text-[20px] font-medium text-white">{label}</span>
                    <span className="block text-[13px] text-chrome-faint">{hint}</span>
                  </span>
                  <ArrowUpRight
                    size={20}
                    aria-hidden
                    className="text-chrome-muted transition-[color,translate] duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-white"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <CompassRule />

      <div className="flex flex-col gap-4 py-9 min-[1400px]:flex-row min-[1400px]:flex-wrap min-[1400px]:items-center min-[1400px]:justify-between min-[1400px]:gap-x-6 min-[1400px]:gap-y-3 lg:max-[1399px]:grid lg:max-[1399px]:grid-cols-2 lg:max-[1399px]:gap-x-10 lg:max-[1399px]:gap-y-3">
        {GROUPS.map((g) => (
          <div
            key={g.label}
            className="flex flex-wrap items-center gap-x-4 gap-y-1 min-[1400px]:flex-nowrap"
          >
            <span className="w-16 text-[13px] text-chrome-faint lg:w-auto">{g.label}</span>
            {g.links.map(([href, label]) => (
              <Link
                key={href}
                href={href}
                className={`inline-flex min-h-11 items-center text-white/90 lg:min-h-0 ${LINK}`}
              >
                {label}
              </Link>
            ))}
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-4 border-t border-chrome-rule pt-6 text-[13px] sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-5">
          <Logo tone="dark" />
          <span className="flex items-center gap-2">
            <Flag />
            Built with love in Poland
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <span className="text-chrome-faint">
            © {year} {COMPANY.name}, {COMPANY.country}
          </span>
          <Link href="/terms" className={LINK}>
            Terms of service
          </Link>
          <Link href="/privacy" className={LINK}>
            Privacy policy
          </Link>
          <a href={X_URL} target="_blank" rel="noopener me" className={LINK}>
            BearingInsider on X
          </a>
          {GA_ID ? (
            <button type="button" data-consent-open className={`cursor-pointer ${LINK}`}>
              Cookie settings
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
