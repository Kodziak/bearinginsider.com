import { ExternalLink } from 'lucide-react';
import type { EquityGroup } from '@/lib/equity-groups';
import { date, utcStamp } from '@/lib/format';
import { getTickerNews, type NewsItem } from '@/lib/news';
import { Section } from './issuer-asset';

const EVENT: Record<string, string> = {
  earnings: 'Earnings',
  guidance: 'Guidance',
  ma: 'M&A',
  regulatory: 'Regulatory',
  product: 'Product',
  analyst: 'Analyst',
  macro: 'Macro',
  personnel: 'People',
  legal: 'Legal',
};

function Row({ n }: { n: NewsItem }) {
  const meta = [
    n.publisher,
    n.eventType && EVENT[n.eventType] ? EVENT[n.eventType] : null,
    n.role === 'read_across' ? 'Mentioned' : null,
    n.sourceCount > 1 ? `${n.sourceCount} sources` : null,
  ].filter(Boolean);
  return (
    <li className="group relative grid grid-cols-[88px_minmax(0,1fr)] items-baseline gap-x-4 gap-y-0.5 border-b border-rule py-2.5 last:border-0 sm:grid-cols-[88px_minmax(0,1fr)_auto]">
      <span className="col-start-1 row-start-1 font-mono text-[12px] leading-5 text-muted tabular-nums">
        {n.publishedAt ? date(n.publishedAt) : '—'}
      </span>
      <a
        href={n.url}
        target="_blank"
        rel="noopener noreferrer"
        className="col-span-2 row-start-2 text-[14px] leading-5 text-ink group-hover:underline after:absolute after:inset-0 after:content-[''] sm:col-span-1 sm:col-start-2 sm:row-start-1"
      >
        {n.title}
        <ExternalLink size={12} aria-hidden className="ml-1 inline align-[-1px] text-faint" />
      </a>
      {meta.length ? (
        <span
          className="col-start-2 row-start-1 truncate text-right text-[13px] leading-5 text-muted sm:col-start-3 sm:max-w-[360px]"
          title={meta.join(' · ')}
        >
          {meta.join(' · ')}
        </span>
      ) : null}
    </li>
  );
}

/**
 * Headlines about a stock, from Nuanze's news feed, matched on the ticker. US listings only: a
 * ticker on another exchange can be a different company. Renders nothing when there is none.
 */
export async function StockNews({ group }: { group: EquityGroup | null }) {
  if (!group || group.mic) return null;
  const news = await getTickerNews(group.ticker);
  if (!news || news.items.length === 0) return null;
  return (
    <Section
      title="News"
      subtitle={`Headlines tagged ${group.ticker}, newest first. Links open the publisher’s site.`}
    >
      <ul>
        {news.items.map((n) => (
          <Row key={n.id} n={n} />
        ))}
      </ul>
      <p className="mt-3 text-[13px] text-muted">
        Source: Nuanze news feed
        {news.asOf ? `, as of ${utcStamp(news.asOf)}` : ''}.{' '}
        {news.total > news.items.length
          ? `${news.items.length} of ${news.total} stories since ${news.since ? date(news.since) : 'the feed began'}. `
          : ''}
        Stories are matched to the ticker by Nuanze’s tags, which can be wrong; we show headlines
        and links only.
      </p>
    </Section>
  );
}
