import { ArrowDown } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui';
import { asOfLabel } from '@/lib/as-of';
import { RISK_KEYS, RISK_LABEL, type RiskFacts, type RiskKey } from '@/lib/risk-facts';

/**
 * The six risk facts of a product in one card near the top of its page. Each fact links to the
 * section with its detail and carries its source and as-of. Facts only: no score or verdict, and
 * "Not recorded" says why instead of showing a zero.
 */
export function RiskFactsCard({
  facts,
  anchors,
}: {
  facts: RiskFacts;
  /** Section id on this page for each fact; a fact without one gets no link. */
  anchors: Partial<Record<RiskKey, string>>;
}) {
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Risk facts"
        subtitle="The same six facts for every product, each with its source and as-of. Not a score or a rating."
      />
      <dl className="mt-4 grid grid-cols-1 gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
        {RISK_KEYS.map((k) => {
          const f = facts[k];
          const href = anchors[k];
          return (
            <div key={k} className="flex min-w-0 flex-col gap-1 border-b border-rule py-3">
              <dt className="flex items-center justify-between gap-3 text-[13px] text-muted">
                {RISK_LABEL[k]}
                {href ? (
                  <a
                    href={`#${href}`}
                    className="inline-flex min-h-11 items-center gap-1 text-[13px] text-accent hover:underline sm:min-h-0"
                  >
                    Detail <ArrowDown size={12} aria-hidden />
                  </a>
                ) : null}
              </dt>
              <dd className={`text-[15px] ${f.known ? 'text-ink' : 'text-faint'}`}>{f.text}</dd>
              <dd className="text-[13px] text-muted">{f.detail}</dd>
              <dd className="text-[12px] text-faint">
                Source: {f.source}
                {f.asOf ? `, as of ${asOfLabel(f.asOf)}` : ''}
              </dd>
            </div>
          );
        })}
      </dl>
    </Card>
  );
}
