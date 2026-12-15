import type { FeedFacts, MorphoOracleFacts } from '@bearing/core';
import Link from 'next/link';
import { Card, CardHeader, Pill } from '@/components/ui';
import { factKey, marketKey, type FactRow, type MarketOracle } from '@/lib/facts';
import { date, num, pct } from '@/lib/format';
import type { FeedUpdate as IndexedUpdate } from '@/lib/vault';
import { AddressLink, FactSource, Unreadable } from './fact-source';
import { isUnknown, ORACLE_LABEL, span } from './format';

/**
 * Feeds carry no heartbeat on-chain, so lateness is not known. An update more than this long
 * before our read is marked as old. Chosen from the feed ages read on 2026-12-14: most feeds were
 * under a day, NAV feeds that update every few days or weeks reached about 21 days, and the next
 * feed was at 35 days. A month also leaves room for a feed that updates monthly. The mark states
 * the age only: a constant or adapter feed can report an old time and still be as designed.
 */
export const FEED_OLD_DAYS = 30;
const FEED_OLD_SECONDS = FEED_OLD_DAYS * 86_400;

/** The feed's last update is more than FEED_OLD_DAYS before our read. */
const feedIsOld = (f: FeedFacts) => f.ageSeconds !== null && f.ageSeconds > FEED_OLD_SECONDS;

const OldPill = () => <Pill tone="stale">Over {FEED_OLD_DAYS} days old</Pill>;

/** The last update of a feed as a fact: the time, and how long before our read it was. */
function FeedUpdate({ f }: { f: FeedFacts }) {
  if (isUnknown(f, 'updatedAt') || f.updatedAt === null) return <Unreadable />;
  if (f.updatedAt <= 0) return <span className="text-muted">Feed reports no update time</span>;
  // A feed can report a time far outside any real date (a sentinel): Date would throw.
  if (!Number.isFinite(new Date(f.updatedAt * 1000).getTime()))
    return <span className="text-muted">Feed reports an update time that is not a date</span>;
  const old = feedIsOld(f);
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <span title={new Date(f.updatedAt * 1000).toISOString()}>
        {date(f.updatedAt * 1000)}
        {f.ageSeconds !== null ? (
          <span className="text-muted">
            {' · '}
            <span className={old ? 'text-stale' : undefined}>{span(f.ageSeconds)}</span> before the
            read
          </span>
        ) : null}
      </span>
      {old ? <OldPill /> : null}
    </span>
  );
}

function FeedAnswer({ f }: { f: FeedFacts }) {
  if (f.answerDecimal === null) return <Unreadable />;
  return <span className="font-mono">{num(f.answerDecimal, f.answerDecimal < 10 ? 6 : 2)}</span>;
}

const NO_UPDATES: IndexedUpdate[] = [];

const utc = (iso: string) => `${date(iso)}, ${iso.slice(11, 16)} UTC`;

/**
 * An update the indexer saw after our contract read: the read is periodic, the event log is
 * followed to the chain head, so a feed can post a new round between the two. Null when the read
 * already has the newest round.
 */
function newerThanRead(f: FeedFacts, u: IndexedUpdate | undefined): IndexedUpdate | null {
  if (!u || f.updatedAt === null || isUnknown(f, 'updatedAt')) return null;
  return Date.parse(u.at) > f.updatedAt * 1000 + 1000 ? u : null;
}

function NewerUpdate({ u }: { u: IndexedUpdate }) {
  return (
    <p className="mt-1.5 text-[13px] text-muted">
      Newer update since this read: <span className="font-mono text-ink">{num(u.nav, 6)}</span> at{' '}
      {utc(u.at)}
      {u.round ? `, round ${u.round}` : ''} (AnswerUpdated event, indexed). The page’s NAV uses this
      one.
    </p>
  );
}

/** Midas: the NAV feed(s) of the product. */
export function MidasFeedsCard({
  feeds,
  updates = NO_UPDATES,
}: {
  feeds: FactRow<FeedFacts>[];
  /** Newest AnswerUpdated per feed, from the indexer. */
  updates?: IndexedUpdate[];
}) {
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Price and oracles"
        subtitle="The NAV feed this product reports its price through. Age is shown as a fact, with no judgement."
      />
      {feeds.length === 0 ? (
        <p className="mt-4 text-[14px] text-muted">
          No feed facts have been read for this product.
        </p>
      ) : (
        <div className="@container mt-4">
          <table className="w-full text-[14px]">
            <thead>
              <tr className="border-y border-rule text-left text-[13px] text-muted">
                <th className="py-2 pr-3 font-normal whitespace-nowrap">Feed</th>
                <th className="hidden px-3 py-2 text-right font-normal whitespace-nowrap @min-[480px]:table-cell">
                  Latest answer
                </th>
                <th className="hidden px-3 py-2 font-normal whitespace-nowrap @min-[480px]:table-cell">
                  Last update
                </th>
                <th className="hidden py-2 pl-3 font-normal whitespace-nowrap @min-[760px]:table-cell">
                  Source
                </th>
              </tr>
            </thead>
            <tbody>
              {feeds.map((r) => {
                const newer = newerThanRead(
                  r.facts,
                  updates.find(
                    (u) => u.chainId === r.chainId && u.address === r.address.toLowerCase(),
                  ),
                );
                const source = (
                  <FactSource
                    chainId={r.chainId}
                    address={r.address}
                    block={r.blockNumber}
                    checkedAt={r.checkedAt}
                    showTime
                  />
                );
                return (
                  <tr
                    key={factKey(r.chainId, r.address)}
                    className="border-b border-rule align-top"
                  >
                    <td className="py-3 pr-3">
                      <div className="font-medium wrap-anywhere">
                        {r.facts.description ?? 'Unnamed feed'}
                      </div>
                      <AddressLink chainId={r.chainId} address={r.address} />
                      <div className="mt-1.5 flex flex-col gap-1 text-[13px] @min-[480px]:hidden">
                        <span>
                          <span className="text-muted">Latest answer </span>
                          <FeedAnswer f={r.facts} />
                        </span>
                        <span>
                          <span className="text-muted">Last update </span>
                          <FeedUpdate f={r.facts} />
                        </span>
                      </div>
                      <div className="mt-1 @min-[760px]:hidden">{source}</div>
                      {newer ? <NewerUpdate u={newer} /> : null}
                    </td>
                    <td className="hidden px-3 py-3 text-right @min-[480px]:table-cell">
                      <FeedAnswer f={r.facts} />
                    </td>
                    <td className="hidden px-3 py-3 @min-[480px]:table-cell">
                      <FeedUpdate f={r.facts} />
                    </td>
                    <td className="hidden py-3 pl-3 @min-[760px]:table-cell">{source}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-[12px] text-faint">
        Source: latestRoundData() and description() of the feed contract, read at the block and time
        shown; a round posted after that read is shown from the feed’s AnswerUpdated events. The
        heartbeat is not on-chain, so we do not say whether an update is late; an update more than{' '}
        {FEED_OLD_DAYS} days before the read is marked as old.
      </p>
    </Card>
  );
}

/** "Dec 6, 2026" over "15 h before the read", so feeds line up in their column. */
function FeedAge({ f }: { f: FeedFacts }) {
  if (isUnknown(f, 'updatedAt') || f.updatedAt === null) return <Unreadable />;
  if (f.updatedAt <= 0) return <span className="text-muted">Feed reports no update time</span>;
  // A feed can report a time far outside any real date (a sentinel): Date would throw.
  if (!Number.isFinite(new Date(f.updatedAt * 1000).getTime()))
    return <span className="text-muted">Feed reports an update time that is not a date</span>;
  const old = feedIsOld(f);
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-2 gap-y-1 @min-[720px]:justify-end">
      <span title={new Date(f.updatedAt * 1000).toISOString()} className="tabular-nums">
        {f.ageSeconds !== null ? (
          <>
            <span className={old ? 'text-stale' : undefined}>{span(f.ageSeconds)}</span>{' '}
            <span className="text-muted">before the read</span>
          </>
        ) : (
          date(f.updatedAt * 1000)
        )}
      </span>
      {old ? <OldPill /> : null}
    </span>
  );
}

/** Feed rows: pair, address, last update. Columns align across every market in the card. */
function FeedList({ chainId, feeds }: { chainId: number; feeds: FactRow<FeedFacts>[] }) {
  return (
    <ul className="flex flex-col">
      {feeds.map((fd) => (
        <li
          key={fd.address}
          className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 py-1.5 @min-[720px]:grid-cols-[minmax(0,1fr)_8.5rem_11rem]"
        >
          <span className="min-w-0 truncate text-ink" title={fd.facts.description ?? undefined}>
            {fd.facts.description ?? 'Unnamed feed'}
          </span>
          <span className="text-right @min-[720px]:text-left">
            <AddressLink chainId={chainId} address={fd.address} />
          </span>
          <span className="col-span-2 text-[13px] text-muted @min-[720px]:col-span-1 @min-[720px]:text-right @min-[720px]:text-[14px] @min-[720px]:text-ink">
            <span className="@min-[720px]:hidden">Last update </span>
            <FeedAge f={fd.facts} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** What the oracle reads: its type, then its feeds, the vault it converts through, or a constant. */
function OracleDetail({ o, feeds }: { o: MarketOracle['oracle']; feeds: FactRow<FeedFacts>[] }) {
  if (!o) return <span className="text-faint">Not read yet</span>;
  const f = o.facts;
  const c = o.chainId;
  const vaults = [f.baseVault, f.quoteVault].filter((a): a is string => !!a && !/^0x0+$/.test(a));
  const missing = f.classification === 'feeds' ? f.feeds.length - feeds.length : 0;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 @min-[720px]:grid-cols-[minmax(0,1fr)_8.5rem_11rem]">
        <span className="font-medium text-ink">
          {ORACLE_LABEL[f.classification] ?? f.classification}
        </span>
        <span className="text-right @min-[720px]:text-left">
          <AddressLink chainId={c} address={o.address} />
        </span>
        <span className="hidden text-right text-[13px] text-faint @min-[720px]:inline">
          Oracle contract
        </span>
      </div>
      {f.classification === 'feeds' ? (
        <>
          {feeds.length ? <FeedList chainId={c} feeds={feeds} /> : null}
          {missing > 0 ? (
            <span className="text-[13px] text-faint">
              {missing} feed{missing === 1 ? '' : 's'} not read yet
            </span>
          ) : null}
          {f.usesVault && vaults.length > 0 ? (
            <span className="text-[13px] text-muted">
              Also converts through vault{vaults.length > 1 ? 's' : ''}{' '}
              {vaults.map((v) => (
                <AddressLink key={v} chainId={c} address={v} />
              ))}
            </span>
          ) : null}
        </>
      ) : f.classification === 'vault-rate' ? (
        <span className="text-muted">
          Price follows the exchange rate of{' '}
          {vaults.map((v) => (
            <AddressLink key={v} chainId={c} address={v} />
          ))}
          , no external feed.
        </span>
      ) : f.classification === 'fixed-price' ? (
        <span className="text-muted">No feed and no vault: the price is a constant.</span>
      ) : (
        <span className="text-muted">
          {f.unknown.length > 0
            ? 'Could not read'
            : 'Does not answer the standard Morpho Chainlink oracle getters, so its inputs are not decoded.'}
        </span>
      )}
    </div>
  );
}

export interface OracleMarketRow {
  chainId: number;
  marketId: string;
  label: string;
  /** Share of vault assets. */
  share: number;
  href: string;
  external: boolean;
}

/** Morpho vault: for every market it lends into, the market's oracle and what it reads. */
export function MorphoOraclesCard({
  rows,
  oracles,
}: {
  rows: OracleMarketRow[];
  oracles: Map<string, MarketOracle>;
}) {
  const read = rows.flatMap((r) => {
    const o = oracles.get(marketKey(r.chainId, r.marketId))?.oracle;
    return o ? [o] : [];
  });
  // Every oracle is read in the same pass, so one block line usually covers them all.
  const blocks = new Set(read.map((o) => o.blockNumber));
  const shared = blocks.size === 1 ? read[0]! : null;
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Price and oracles"
        subtitle="The oracle of each market this vault lends into: what prices the collateral, and when its feeds last updated."
      />
      {rows.length === 0 ? (
        <p className="mt-4 text-[14px] text-muted">The vault has no market allocations.</p>
      ) : (
        <div className="@container mt-4 text-[14px]">
          <div className="hidden border-y border-rule py-2 text-[13px] text-muted @min-[720px]:grid @min-[720px]:grid-cols-[12rem_minmax(0,1fr)] @min-[720px]:gap-x-8">
            <span>Market</span>
            <span className="grid grid-cols-[minmax(0,1fr)_8.5rem_11rem] gap-x-4">
              <span>Oracle and feeds</span>
              <span>Address</span>
              <span className="text-right">Last update</span>
            </span>
          </div>
          <ul>
            {rows.map((r) => {
              const o = oracles.get(marketKey(r.chainId, r.marketId));
              const name = r.external ? (
                <a
                  href={r.href}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-accent hover:underline"
                >
                  {r.label}
                </a>
              ) : (
                <Link href={r.href} className="hover:text-accent hover:underline">
                  {r.label}
                </Link>
              );
              return (
                <li
                  key={r.marketId}
                  className="grid gap-x-8 gap-y-2 border-b border-rule py-4 first:border-t first:border-t-rule @min-[720px]:grid-cols-[12rem_minmax(0,1fr)] @min-[720px]:first:border-t-0"
                >
                  <div className="flex items-baseline justify-between gap-3 @min-[720px]:flex-col @min-[720px]:justify-start @min-[720px]:gap-0.5">
                    <span className="min-w-0 font-medium wrap-anywhere text-ink">{name}</span>
                    <span className="shrink-0 font-mono text-[13px] text-muted tabular-nums">
                      {pct(r.share, 1)}
                      <span className="font-sans"> of assets</span>
                    </span>
                  </div>
                  {r.label === 'Idle market' ? (
                    <span className="text-muted">No collateral, so no oracle</span>
                  ) : (
                    <div className="min-w-0">
                      <OracleDetail o={o?.oracle ?? null} feeds={o?.feeds ?? []} />
                      {!shared && o?.oracle ? (
                        <div className="mt-1">
                          <FactSource
                            chainId={o.oracle.chainId}
                            address={o.oracle.address}
                            block={o.oracle.blockNumber}
                            checkedAt={o.oracle.checkedAt}
                          />
                        </div>
                      ) : null}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <p className="mt-4 text-[12px] text-faint">
        {shared ? (
          <>
            <FactSource
              chainId={shared.chainId}
              address={shared.address}
              block={shared.blockNumber}
              checkedAt={shared.checkedAt}
              label="Every oracle read on-chain"
            />
            .{' '}
          </>
        ) : null}
        Source: the oracle contract&apos;s immutables and its feeds&apos; latestRoundData(). Feed
        age is measured against the block we read at. Heartbeats are not on-chain, so we do not say
        whether an update is late; an update more than {FEED_OLD_DAYS} days before the read is
        marked as old. Hover an age for the exact update time.
      </p>
    </Card>
  );
}

/** Oracle facts for one market, used on the market page. */
export function MarketOracleCard({ o }: { o: MarketOracle | undefined }) {
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Oracle"
        subtitle="What prices the collateral for this market, read from the oracle contract."
      />
      <div className="@container mt-4 text-[14px]">
        <OracleDetail o={o?.oracle ?? null} feeds={o?.feeds ?? []} />
      </div>
      {o?.oracle ? (
        <div className="mt-3 flex flex-col gap-1 border-t border-rule pt-3 text-[13px]">
          <div className="flex items-baseline gap-2">
            <span className="text-faint">Oracle</span>
            <AddressLink chainId={o.oracle.chainId} address={o.oracle.address} />
          </div>
          <FactSource
            chainId={o.oracle.chainId}
            address={o.oracle.address}
            block={o.oracle.blockNumber}
            checkedAt={o.oracle.checkedAt}
          />
          {o.feeds.map((fd) => (
            <FactSource
              key={fd.address}
              chainId={fd.chainId}
              address={fd.address}
              block={fd.blockNumber}
              checkedAt={fd.checkedAt}
              label={`Feed ${fd.facts.description ?? ''} read on-chain`.replace('  ', ' ')}
            />
          ))}
          {o.feeds.length > 0 ? (
            <p className="mt-1 text-[12px] text-faint">
              Feed age is measured against the block we read at. Heartbeats are not on-chain, so we
              do not say whether an update is late; an update more than {FEED_OLD_DAYS} days before
              the read is marked as old.
            </p>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}

export type { MorphoOracleFacts };
