import {
  AUDITS_CHECKED_AT,
  PROVIDER_AUDITS,
  type AuditReport,
  type Provider,
} from '@bearing/registry';
import { ExternalLink } from 'lucide-react';
import { Card, CardHeader, Pill } from '@/components/ui';
import { date } from '@/lib/format';

/** "2025-09" or "2025-09-15" as "Sep 2025" or "Sep 15, 2025". */
function when(d: string): string {
  const [y, m, day] = d.split('-');
  if (!y || !m) return d;
  return day
    ? date(`${d}T00:00:00Z`)
    : date(`${y}-${m}-01T00:00:00Z`, { day: undefined, month: 'short' });
}

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

/** Reports shown before the toggle: the list is newest first and can be long (Spark has 37). */
const SHOWN = 8;

function Report({ r }: { r: AuditReport }) {
  return (
    <li className="flex flex-col gap-1 border-b border-rule py-3 last:border-b-0 sm:flex-row sm:items-baseline sm:gap-4">
      <span className="shrink-0 text-[13px] text-muted tabular-nums sm:w-28">{when(r.date)}</span>
      <span className="min-w-0 flex-1 text-[14px]">
        <span className="font-medium text-ink">{r.auditor}</span>
        {r.kind === 'automated-scan' ? (
          <>
            {' '}
            <Pill tone="muted">Automated scan, not a manual audit</Pill>
          </>
        ) : null}
        <span className="block wrap-anywhere text-muted">{r.scope}</span>
      </span>
      <a
        href={r.reportUrl}
        target="_blank"
        rel="noreferrer"
        className="inline-flex min-h-11 shrink-0 items-center gap-1 text-[13px] text-accent hover:underline sm:min-h-0"
      >
        Report <ExternalLink size={12} />
      </a>
    </li>
  );
}

/**
 * Audit reports of the provider's contracts, as the provider lists them. Reviewed data with its
 * listing page and check date. Without an entry the card says it is our record, not a fact
 * about the provider.
 */
export function AuditsCard({ provider, name }: { provider: Provider; name: string }) {
  const a = PROVIDER_AUDITS[provider];
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Audits"
        subtitle={`Audit reports of ${name}’s contracts, as ${name} lists them. Not a rating.`}
      />
      {!a || a.reports.length === 0 ? (
        <p className="mt-4 text-[14px] text-muted">
          No audit report recorded by us for {name} as of{' '}
          {date(`${a?.checkedAt ?? AUDITS_CHECKED_AT}T00:00:00Z`)}. {a ? `${a.note} ` : ''}This is
          our record only, not a statement that no audit exists.
        </p>
      ) : (
        <>
          <ul className="mt-4 flex flex-col">
            {a.reports.slice(0, SHOWN).map((r) => (
              <Report key={r.reportUrl} r={r} />
            ))}
          </ul>
          {a.reports.length > SHOWN ? (
            <details className="border-t border-rule">
              <summary className="flex min-h-11 cursor-pointer items-center text-[13px] text-muted select-none hover:text-ink">
                Show {a.reports.length - SHOWN} older reports
              </summary>
              <ul className="flex flex-col">
                {a.reports.slice(SHOWN).map((r) => (
                  <Report key={r.reportUrl} r={r} />
                ))}
              </ul>
            </details>
          ) : null}
          <p className="mt-3 text-[12px] text-faint">
            Source: {[...new Set(a.reports.map((r) => host(r.listedAt)))].join(', ')}, checked{' '}
            {date(`${a.checkedAt}T00:00:00Z`)}. {a.note}
          </p>
        </>
      )}
    </Card>
  );
}
