import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { METHODOLOGY_PUBLIC } from '@/lib/site';
import { Avatar, Card, CardHeader, ChainTag } from '@/components/ui';
import { txUrl } from '@/components/risk/format';
import type { ProductEvent } from '@/lib/events';
import { CHAIN_SHORT, initials, shortAddress } from '@/lib/format';
import {
  curatedIncidentsForCurator,
  curatedIncidentsForProduct,
  ONCHAIN_PROVIDERS,
  PROVIDER_EVENT_COVERAGE,
} from '@bearing/core';

const listText = (xs: string[]) =>
  xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;
import { CuratedForVault } from './curated';
import { coverageLabel, KIND_LABEL, observedTitle, SOURCE_NAME, utcStamp } from './format';

/** One event: date, title, kind, source, coverage and a link to the transaction when there is one. */
export function EventRow({
  e,
  trackedSince,
  product,
}: {
  e: ProductEvent;
  trackedSince: string | null;
  /** Set on the global feed: where to find the product. */
  product?: { name: string; href: string; logo?: string | null };
}) {
  const tx = e.txHash ? txUrl(e.chainId, e.txHash) : null;
  return (
    <li className="flex flex-col gap-1 border-t border-rule py-3.5 first:border-t-0 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <p className="text-[12px] text-muted">
          {KIND_LABEL[e.kind] ?? e.kind}
          {e.category === 'detected' ? ' · Detected, unverified' : ''}
        </p>
        {product ? (
          <Link
            href={product.href}
            className="mt-1 flex items-center gap-2 text-[15px] font-medium text-ink hover:underline"
          >
            <Avatar
              text={initials(product.name)}
              src={product.logo ?? null}
              tone="soft"
              size={20}
            />
            {product.name}
          </Link>
        ) : null}
        <p
          className={
            product ? 'mt-0.5 text-[14px] text-muted' : 'mt-0.5 text-[15px] font-medium text-ink'
          }
        >
          {e.title}
        </p>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-faint">
          <span>{SOURCE_NAME[e.source] ?? e.source}</span>
          <span aria-hidden>·</span>
          <span title={observedTitle(e)}>{coverageLabel(e, trackedSince)}</span>
          {e.chainId !== null ? (
            <ChainTag label={CHAIN_SHORT[e.chainId] ?? String(e.chainId)} chainId={e.chainId} />
          ) : null}
          {e.txHash ? (
            tx ? (
              <a
                href={tx}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-muted hover:text-ink hover:underline"
              >
                {shortAddress(e.txHash)}
                <ExternalLink size={11} />
              </a>
            ) : (
              <span className="font-mono">{shortAddress(e.txHash)}</span>
            )
          ) : null}
        </div>
      </div>
      <time
        dateTime={e.at}
        title={utcStamp(e.at)}
        className="shrink-0 font-mono text-[12px] text-faint tabular-nums sm:pt-0.5"
      >
        {utcStamp(e.at)}
      </time>
    </li>
  );
}

/** Wording for the providers whose rules need more than a list of fields. */
const TRACKED_TEXT: Record<string, string> = {
  midas:
    'On-chain NAV updates (a fall of 0.25% or more is listed as detected, unverified), pauses and unpauses, and fee, limit and minimum changes on the Midas vaults, from each contract’s deployment.',
  accountable:
    'Changes in the Accountable API (state, capacity, fees, and APY drops that hold for 3 snapshots in a row) seen between hourly snapshots, from the first snapshot we stored.',
  morpho:
    'Share price drops from 90 days of daily history, and allocation, cap, curator, timelock and fee changes seen between hourly snapshots, from the first snapshot we stored.',
};
/** Providers whose contracts the six-hourly check reads (registry contracts and savings tokens), beside the above. */
const CONTRACT_CHECKED = new Set<string>(['atoma', 'avant', ...ONCHAIN_PROVIDERS]);

/** What detection watches for a provider; null when no rule runs for it. */
function trackedText(provider: string): string | null {
  const text = TRACKED_TEXT[provider];
  if (text) return text;
  const c = PROVIDER_EVENT_COVERAGE[provider];
  if (!c) return null;
  return `Changes seen between consecutive snapshots (${listText(c.tracks)}), from the first snapshot we stored.${
    CONTRACT_CHECKED.has(provider)
      ? ' Owner, Safe and implementation changes come from our contract checks.'
      : ''
  }`;
}

/** Incidents and changes of one product. Incidents first; changes behind a toggle. */
export function EventsCard({
  events,
  provider,
  providerName,
  trackedSince,
  slug,
  curator,
}: {
  events: ProductEvent[];
  provider: string;
  /** Display name of the provider, for the empty state. */
  providerName?: string;
  trackedSince: string | null;
  slug?: string;
  curator?: string | null;
}) {
  const direct = slug ? curatedIncidentsForProduct(slug) : [];
  const curatorOnly = slug ? curatedIncidentsForCurator(curator, slug) : [];
  const detected = events.filter((e) => e.category === 'detected');
  const changes = events.filter((e) => e.category === 'change');
  const tracked = trackedText(provider);
  // No detection for this provider and nothing recorded: say so, never "no incidents recorded".
  const undetected = tracked === null && events.length === 0;
  const since =
    provider === 'midas'
      ? 'since deployment'
      : trackedSince
        ? `since ${utcStamp(trackedSince)}`
        : '';
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Incidents and changes"
        subtitle="Documented incidents, changes and unverified detections for this product, each with its source. Not a rating."
      />
      <CuratedForVault direct={direct} curatorOnly={curatorOnly} curator={curator ?? null} />
      {undetected ? (
        <p className="mt-5 text-[14px] text-muted">
          Changes and incidents are not detected for {providerName ?? provider} yet. Nothing is
          recorded here, which does not mean nothing has happened.
        </p>
      ) : null}
      {undetected ? null : (
        <>
          <h3 className="mt-6 text-[13px] text-muted">Detected, unverified ({detected.length})</h3>
          <p className="mt-1 text-[13px] text-faint">
            Found by an automatic rule, not checked by anyone. Not incidents.
          </p>
          {detected.length === 0 ? (
            <p className="mt-2 text-[14px] text-muted">
              Nothing detected {since}.{tracked ? ` Tracked: ${tracked}` : ''}
            </p>
          ) : (
            <ul className="mt-2">
              {detected.slice(0, 6).map((e) => (
                <EventRow key={e.id} e={e} trackedSince={trackedSince} />
              ))}
            </ul>
          )}
          {detected.length > 6 ? (
            <details className="mt-1">
              <summary className="cursor-pointer text-[13px] text-muted select-none hover:text-ink">
                Show {detected.length - 6} older detections
              </summary>
              <ul>
                {detected.slice(6).map((e) => (
                  <EventRow key={e.id} e={e} trackedSince={trackedSince} />
                ))}
              </ul>
            </details>
          ) : null}
          <details className="group mt-5 border-t border-rule pt-4">
            <summary className="cursor-pointer text-[13px] text-muted select-none hover:text-ink">
              Changes ({changes.length})
            </summary>
            {changes.length === 0 ? (
              <p className="mt-2 text-[14px] text-muted">No changes recorded {since}.</p>
            ) : (
              <ul className="mt-2">
                {changes.map((e) => (
                  <EventRow key={e.id} e={e} trackedSince={trackedSince} />
                ))}
              </ul>
            )}
          </details>
        </>
      )}
      <p className="mt-4 text-[12px] text-faint">
        <Link href="/incidents" className="text-accent hover:underline">
          All documented incidents
        </Link>
        {METHODOLOGY_PUBLIC ? (
          <>
            {' · '}
            <Link href="/methodology#events" className="text-accent hover:underline">
              How incidents and changes are defined
            </Link>
          </>
        ) : null}
      </p>
    </Card>
  );
}
