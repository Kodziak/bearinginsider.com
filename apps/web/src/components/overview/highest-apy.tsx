import Link from 'next/link';
import { APY_METHOD_GENERAL, ApyInfo, ApyWindows } from '@/components/apy-windows';
import { HoverTip } from '@/components/hover-tip';
import { Avatar, Card, CardHeader, Pill } from '@/components/ui';
import type { Universe } from '@/lib/data';
import { getEvents } from '@/lib/events';
import { date, pct, usd } from '@/lib/format';
import { productLogo } from '@/lib/logos';
import { EXIT_LABEL, TOP_APY_MIN_TVL as MIN_TVL } from '@/lib/filters';
import { asOfLabel, oldest } from '@/lib/as-of';
import { houseApyOf } from '@/lib/house-apy';
import { isMeasured, yieldDrivers } from '@/lib/overview';
import { getTerms } from '@/lib/terms';
import { apyRankable } from '@/lib/rankable';
import { PROVIDERS } from '@/lib/providers';

const DAY = 86_400_000;
const INCIDENT_DAYS = 90;

/** Latest NAV-drop incident per product slug over the last 90 days. Empty when events fail. */
async function navDrops(now: number): Promise<Map<string, number>> {
  try {
    const events = await getEvents({
      category: 'incident',
      kind: 'nav-drop',
      sinceMs: now - INCIDENT_DAYS * DAY,
      limit: 500,
    });
    const out = new Map<string, number>();
    for (const e of events) {
      const at = Date.parse(e.at);
      if (at > (out.get(e.productSlug) ?? 0)) out.set(e.productSlug, at);
    }
    return out;
  } catch {
    return new Map();
  }
}

const ROWS = 10;

/**
 * Top 30-day house APYs (house-apy.ts), one method for every row, among products not below their NAV high with at least $2M of measured TVL. Each row
 * says where the yield comes from (yieldDrivers) and how it exits, so a high number reads with its
 * kind of risk next to it.
 */
export async function HighestApy({ u }: { u: Universe }) {
  const [drops, terms] = await Promise.all([navDrops(u.now), getTerms(u).catch(() => null)]);
  const rows = u.vaults
    .filter(isMeasured)
    .filter((v) => v.tvlUsd >= MIN_TVL && houseApyOf(v) !== null && apyRankable(v))
    .toSorted((a, b) => houseApyOf(b)! - houseApyOf(a)!)
    .slice(0, ROWS);
  const asOf = oldest(...rows.map((v) => v.houseApy!.toT));
  return (
    <Card className="flex min-w-0 flex-col p-4 sm:p-5 lg:p-6">
      <CardHeader
        title={
          <span className="inline-flex items-center gap-1.5">
            <HoverTip
              buttonClassName="underline decoration-s3 decoration-dotted underline-offset-4 transition-colors duration-150 hover:decoration-faint"
              trigger="Highest 30-day APY"
              content="The realised change of each product’s own share price or NAV over about 30 days, compounded to a year, after fees, rewards not included. Products with only a provider-reported figure (a spot rate, a 7-day window, or as stated) are not ranked here."
            />
            <ApyInfo lines={APY_METHOD_GENERAL} align="start" />
          </span>
        }
        subtitle={`Products above ${usd(MIN_TVL)} TVL, with what drives the yield and how it exits${asOf ? `. As of ${asOfLabel(asOf)}, the oldest window end` : ''}`}
      />
      {rows.length === 0 ? (
        <p className="mt-4 text-[14px] text-muted">
          No product above {usd(MIN_TVL)} has a 30-day APY.
        </p>
      ) : (
        <ul className="mt-3">
          {rows.map((v, i) => {
            const exit = terms?.[v.slug]?.exit;
            const tags = yieldDrivers(v);
            return (
              <li key={v.slug} className="border-b border-rule last:border-0">
                <Link
                  href={`/vaults/${v.slug}`}
                  className="flex min-h-16 items-center gap-3 py-2.5 hover:bg-wash"
                >
                  <span className="w-4 shrink-0 font-mono text-[12px] text-faint">{i + 1}</span>
                  <Avatar text={v.name.slice(0, 2)} src={productLogo(v)} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] text-ink">
                      {v.name}
                      <span className="text-muted">
                        {' · '}
                        {PROVIDERS[v.provider].name}
                        {v.curator ? ` · ${v.curator}` : ''}
                      </span>
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-1.5">
                      {tags.map((t) => (
                        <Pill key={t} tone="muted">
                          {t}
                        </Pill>
                      ))}
                      {drops.has(v.slug) ? (
                        <Pill
                          tone="stale"
                          title={`NAV drop recorded on ${date(drops.get(v.slug)!)}, within the last ${INCIDENT_DAYS} days`}
                        >
                          NAV drop, {INCIDENT_DAYS}d
                        </Pill>
                      ) : null}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end">
                    <span className="font-mono text-[15px] text-ink tabular-nums">
                      <span className="mr-1.5 font-sans text-[12px] text-faint">30d</span>
                      {pct(houseApyOf(v))}
                    </span>
                    {v.netApyMethod === 'house' ? <ApyWindows v={v} /> : null}
                    {exit && exit !== 'unknown' ? (
                      <span className="text-[12px] text-muted">
                        Exit: {EXIT_LABEL[exit].toLowerCase()}
                      </span>
                    ) : null}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <Link
        href={`/vaults?minTvl=${MIN_TVL}&sort=apy&dir=desc`}
        className="mt-auto inline-flex min-h-11 items-center self-start pt-2 text-[14px] text-accent hover:underline"
      >
        View vaults with {usd(MIN_TVL)}+ TVL by APY
      </Link>
    </Card>
  );
}
