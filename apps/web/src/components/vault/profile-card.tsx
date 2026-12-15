import { PRODUCT_PROFILES, type SourcedFact } from '@bearing/registry';
import { Card, CardHeader } from '@/components/ui';
import { date } from '@/lib/format';

const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

/**
 * Strategy, exposure, custody and manager in the issuer's own words (reviewed, with the page each
 * fact is from). Nothing for a product we hold no reviewed profile for.
 */
export function ProfileCard({ slug }: { slug: string }) {
  const p = PRODUCT_PROFILES[slug];
  if (!p) return null;
  const rows: [string, SourcedFact | undefined][] = [
    ['Strategy', p.strategy],
    ['Exposure', p.exposure],
    ['Custody and counterparty', p.custody],
    ['Manager', p.manager],
    ['Fees', p.fees],
  ];
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Strategy and exposure"
        subtitle={`As the issuer describes it, per ${p.per}, shortened. Not a rating.`}
      />
      <dl className="mt-4">
        {rows.map(([label, f]) =>
          f ? (
            <div
              key={label}
              className="grid gap-1 border-b border-rule py-3 last:border-b-0 sm:grid-cols-[200px_minmax(0,1fr)] sm:gap-6"
            >
              <dt className="text-[13px] text-muted">{label}</dt>
              <dd className="text-[14px] text-ink">
                {f.text}{' '}
                <a
                  href={f.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[12px] whitespace-nowrap text-accent hover:underline"
                >
                  {host(f.url)}
                </a>
              </dd>
            </div>
          ) : null,
        )}
      </dl>
      <p className="mt-3 text-[12px] text-faint">
        Checked {date(`${p.checkedAt}T00:00:00Z`)}.
        {p.notPublished?.length
          ? ` Not published by the issuer: ${p.notPublished.join('; ')}.`
          : ''}
      </p>
    </Card>
  );
}
