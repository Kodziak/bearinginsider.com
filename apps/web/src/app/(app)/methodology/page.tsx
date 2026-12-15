import { METHODOLOGY_CHANGELOG, METHODOLOGY_VERSION, METRIC_GROUPS } from '@bearing/core';
import { ChevronDown } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { METHODOLOGY_PUBLIC } from '@/lib/site';
import { PageHeader } from '@/components/page-header';
import { Card } from '@/components/ui';
import { asOfLabel } from '@/lib/as-of';
import { pageMetadata } from '@/lib/seo';
import { methodologySections, type Entry, type Link as EntryLink } from './content';
import { Dictionary } from './dictionary';

export const metadata: Metadata = pageMetadata({
  title: 'Methodology: how every number is defined',
  description:
    'How BearingInsider measures the 30-day APY, TVL and incentives, assigns categories, records incidents and changes, and where each number comes from.',
  path: '/methodology',
});

const H2 = 'text-[21px] font-medium tracking-[-0.02em] text-ink sm:text-[24px]';
const LINK = 'text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink';
/** Room above an anchor target for the sticky top bar below xl. */
const ANCHOR = 'scroll-mt-24 xl:scroll-mt-8';

export default function MethodologyPage() {
  if (!METHODOLOGY_PUBLIC) notFound();
  const sections = methodologySections();
  const latest = METHODOLOGY_CHANGELOG[0]!;
  const contents = [
    ...sections.map((s) => ({ href: `#${s.id}`, label: s.title })),
    { href: '#dictionary', label: 'Metric dictionary' },
    { href: '#changelog', label: 'Changelog' },
  ];

  return (
    <div className="mx-auto max-w-[1600px]">
      <PageHeader
        exports={false}
        title="Methodology"
        subtitle={`How every number on BearingInsider is defined, where it comes from and when we hold it back. Version ${METHODOLOGY_VERSION}, updated ${asOfLabel(`${latest.date}T00:00:00Z`)}.`}
      />

      <div className="mt-6 grid gap-10 sm:mt-8 xl:grid-cols-[220px_minmax(0,1fr)]">
        <nav
          aria-label="On this page"
          className="hidden xl:sticky xl:top-8 xl:block xl:max-h-[calc(100dvh-64px)] xl:self-start xl:overflow-y-auto xl:pr-2"
        >
          <ul className="flex flex-col gap-0.5 text-[14px]">
            {contents.map((c) => (
              <li key={c.href}>
                <a
                  href={c.href}
                  className="block rounded-full px-2 py-1 text-muted transition-colors duration-150 hover:text-ink"
                >
                  {c.label}
                </a>
                {c.href === '#dictionary' ? (
                  <ul className="flex flex-col gap-0.5">
                    {METRIC_GROUPS.map((g) => (
                      <li key={g.id}>
                        <a
                          href={`#group-${g.id}`}
                          className="block rounded-full px-2 py-1 pl-4 text-[13px] text-muted transition-colors duration-150 hover:text-ink"
                        >
                          {g.label}
                        </a>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        </nav>

        <div className="min-w-0">
          <Card className="px-4 py-2 sm:px-6 lg:px-8">
            <div className="max-w-[666px]">
              <details className="group mt-4 rounded-2xl bg-tile xl:hidden">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-4 text-[15px] font-medium text-ink [&::-webkit-details-marker]:hidden">
                  On this page
                  <span aria-hidden className="text-muted group-open:hidden">
                    Show
                  </span>
                  <span aria-hidden className="hidden text-muted group-open:inline">
                    Hide
                  </span>
                </summary>
                <ol className="flex flex-col px-2 pb-3">
                  {contents.map((c) => (
                    <li key={c.href}>
                      <a
                        href={c.href}
                        className="flex min-h-11 items-center rounded-full px-2 text-[15px] text-muted hover:text-ink"
                      >
                        {c.label}
                      </a>
                    </li>
                  ))}
                </ol>
              </details>

              {sections.map((s, i) => (
                <section
                  key={s.id}
                  id={s.id}
                  aria-labelledby={`${s.id}-title`}
                  className={`${ANCHOR} py-8 ${i ? 'border-t border-rule' : ''}`}
                >
                  <h2 id={`${s.id}-title`} className={H2}>
                    {s.title}
                  </h2>
                  <p className="mt-2 text-[16px] leading-relaxed text-ink">{s.lead}</p>
                  <div className="mt-6 flex flex-col gap-6">
                    {s.entries
                      .filter((e) => !e.collapsed)
                      .map((e) => (
                        <EntryBlock key={e.title} e={e} />
                      ))}
                  </div>
                  {s.entries.some((e) => e.collapsed) ? (
                    <div className="mt-6 border-t border-rule">
                      {s.entries
                        .filter((e) => e.collapsed)
                        .map((e) => (
                          <details key={e.title} className="group border-b border-rule">
                            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 py-3 [&::-webkit-details-marker]:hidden">
                              <h3 className="text-[16px] font-medium text-ink">{e.title}</h3>
                              <ChevronDown
                                size={18}
                                aria-hidden
                                className="shrink-0 text-muted transition-transform duration-200 group-open:rotate-180"
                              />
                            </summary>
                            <div className="pb-5">
                              <EntryBody e={e} />
                            </div>
                          </details>
                        ))}
                    </div>
                  ) : null}
                </section>
              ))}

              <section
                id="dictionary"
                aria-labelledby="dictionary-title"
                className={`${ANCHOR} border-t border-rule py-8`}
              >
                <h2 id="dictionary-title" className={H2}>
                  Metric dictionary
                </h2>
                <p className="mt-2 text-[16px] leading-relaxed text-ink">
                  Every metric with its definition, formula, unit, sources and caveats. Open an
                  entry for the detail. The same text is at{' '}
                  <Link href="/llms-full.txt" className={LINK}>
                    llms-full.txt
                  </Link>
                  .
                </p>
                <Dictionary />
              </section>

              <section
                id="changelog"
                aria-labelledby="changelog-title"
                className={`${ANCHOR} border-t border-rule py-8`}
              >
                <h2 id="changelog-title" className={H2}>
                  Changelog
                </h2>
                <ol className="mt-5 flex flex-col gap-5">
                  {METHODOLOGY_CHANGELOG.map((c) => (
                    <li key={c.version}>
                      <div className="flex flex-wrap items-baseline gap-x-3">
                        <span className="font-mono text-[15px] text-ink">{c.version}</span>
                        <time dateTime={c.date} className="text-[14px] text-muted">
                          {asOfLabel(`${c.date}T00:00:00Z`)}
                        </time>
                      </div>
                      <ul className="mt-1 list-disc pl-5 text-[15px] leading-relaxed text-muted">
                        {c.changes.map((x) => (
                          <li key={x} className="mt-1 first:mt-0">
                            {x}
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ol>
              </section>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function EntryBlock({ e }: { e: Entry }) {
  return (
    <div>
      <h3 className="text-[16px] font-medium text-ink">{e.title}</h3>
      <div className="mt-1">
        <EntryBody e={e} />
      </div>
    </div>
  );
}

function EntryBody({ e }: { e: Entry }) {
  return (
    <div className="text-[15px] leading-relaxed text-muted">
      {e.body ? <p>{e.body}</p> : null}
      {e.list?.length ? (
        <ul className={`list-disc pl-5 [overflow-wrap:anywhere] ${e.body ? 'mt-2' : ''}`}>
          {e.list.map((l, i) => (
            <li key={i} className="mt-1 first:mt-0">
              {l}
            </li>
          ))}
        </ul>
      ) : null}
      {e.links?.length ? (
        <p className="mt-2 flex flex-wrap gap-x-4 text-[14px]">
          {e.links.map((l) => (
            <EntryAnchor key={l.href} l={l} />
          ))}
        </p>
      ) : null}
    </div>
  );
}
function EntryAnchor({ l }: { l: EntryLink }) {
  const cls = `inline-flex min-h-11 items-center sm:min-h-0 ${LINK}`;
  return l.href.startsWith('/') ? (
    <Link href={l.href} className={cls}>
      {l.label}
    </Link>
  ) : (
    <a href={l.href} target="_blank" rel="noopener noreferrer" className={cls}>
      {l.label}
    </a>
  );
}
