import type { ReactNode } from 'react';
import { PageHeader } from '@/components/page-header';
import { Card } from '@/components/ui';
import { COMPANY } from '@/lib/site';

export const LEGAL_UPDATED = '15 December 2026';

/** Contact line used in both documents. */
export function Contact() {
  return (
    <a
      href={`mailto:${COMPANY.email}`}
      className="text-ink underline decoration-s3 underline-offset-2 hover:decoration-ink"
    >
      {COMPANY.email}
    </a>
  );
}

/** A legal document: header, a short summary card, then numbered sections in one readable column. */
export function LegalPage({
  title,
  summary,
  sections,
  updated = LEGAL_UPDATED,
}: {
  title: string;
  summary: ReactNode;
  /** Date shown under the title. Defaults to LEGAL_UPDATED. */
  updated?: string;
  sections: { id: string; title: string; body: ReactNode }[];
}) {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader exports={false} title={title} subtitle={`Last updated ${updated}`} />
      <Card className="p-4 sm:p-5 lg:p-7">
        <div className="grid gap-8 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-12">
          <nav aria-label="Sections" className="hidden lg:block">
            <ol className="sticky top-24 flex flex-col gap-2 text-[13px]">
              {sections.map((s, i) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="flex gap-2 text-muted hover:text-ink">
                    <span className="w-5 shrink-0 font-mono text-faint tabular-nums">{i + 1}</span>
                    {s.title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
          <div className="max-w-[666px]">
            <div className="rounded-xl bg-wash p-4 text-[15px] leading-relaxed text-ink sm:p-5 [&_ul]:flex [&_ul]:list-disc [&_ul]:flex-col [&_ul]:gap-1 [&_ul]:pl-5">
              {summary}
            </div>
            {sections.map((s, i) => (
              <section
                key={s.id}
                id={s.id}
                className="mt-8 scroll-mt-24 border-t border-rule pt-6 first-of-type:mt-8"
              >
                <h2 className="flex gap-3 text-[17px] font-medium tracking-[-0.01em] text-ink">
                  <span className="font-mono text-faint tabular-nums">{i + 1}</span>
                  {s.title}
                </h2>
                <div className="mt-3 flex flex-col gap-3 text-[15px] leading-relaxed text-muted [&_li]:pl-1 [&_strong]:font-medium [&_strong]:text-ink [&_ul]:flex [&_ul]:list-disc [&_ul]:flex-col [&_ul]:gap-2 [&_ul]:pl-5">
                  {s.body}
                </div>
              </section>
            ))}
          </div>
        </div>
      </Card>
    </div>
  );
}
