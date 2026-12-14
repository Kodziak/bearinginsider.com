import { ExternalLink } from 'lucide-react';
import { CopyText } from './copy-text';
import type { EquityFeeds } from '@/lib/equities';
import { date, shortAddress } from '@/lib/format';
import { xstockNetwork } from '@bearing/core';

/** Backed's feed type in words: "PullBased" → "Pull-based". */
const feedTypeLabel = (t: string) =>
  t
    .replace(/([a-z])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());

const label = (n: string) => xstockNetwork(n)?.label ?? n;

const shortId = (s: string) => (s.length > 16 ? `${s.slice(0, 8)}…${s.slice(-6)}` : s);

/** Provider names as Backed gives them, spaced for reading. */
const provider = (s: string) =>
  s === 'ChainlinkCCIP' ? 'Chainlink CCIP' : s.replace(/([a-z])([A-Z])/g, '$1 $2');

/** The identifier a feed is known by: Data Streams feed id, Pyth Lazer or Hermes id, or contract. */
function feedKey(o: EquityFeeds['oracles'][number]): { text: string; full: string; kind: string } {
  if (o.feedId) return { text: shortId(o.feedId), full: o.feedId, kind: 'Feed id' };
  if (o.hermesId) return { text: shortId(o.hermesId), full: o.hermesId, kind: 'Hermes id' };
  if (o.pythLazerId !== null)
    return { text: String(o.pythLazerId), full: String(o.pythLazerId), kind: 'Lazer id' };
  if (o.address) return { text: shortAddress(o.address), full: o.address, kind: 'Contract' };
  return { text: '—', full: '', kind: '' };
}

export function OraclesTable({ oracles }: { oracles: EquityFeeds['oracles'] }) {
  return (
    <div className="@container -mx-4 sm:-mx-5 lg:-mx-7">
      <table className="w-full text-[14px]">
        <thead>
          <tr className="border-y border-rule bg-wash text-left text-[13px] text-muted">
            <th scope="col" className="py-3 pr-3 pl-4 font-medium sm:pl-5 lg:pl-7">
              Network
            </th>
            <th scope="col" className="hidden px-3 py-3 font-medium @min-[560px]:table-cell">
              Provider
            </th>
            <th scope="col" className="px-3 py-3 font-medium">
              Feed id
            </th>
            <th
              scope="col"
              className="hidden py-3 pr-4 pl-3 text-right font-medium sm:pr-5 lg:pr-7 @min-[720px]:table-cell"
            >
              Listed since
            </th>
          </tr>
        </thead>
        <tbody>
          {oracles.map((o, i) => {
            const k = feedKey(o);
            return (
              <tr
                key={`${o.network}-${o.managedBy}-${i}`}
                className="border-b border-rule last:border-0"
              >
                <td className="py-3 pr-3 pl-4 sm:pl-5 lg:pl-7">
                  <span className="block font-medium text-ink">{label(o.network)}</span>
                  <span className="block text-[13px] text-muted @min-[560px]:hidden">
                    {provider(o.managedBy)}
                    {o.feedType ? ` · ${feedTypeLabel(o.feedType)}` : ''}
                  </span>
                  {o.createdAt ? (
                    <span className="block text-[12px] text-muted @min-[720px]:hidden">
                      Since {date(o.createdAt)}
                    </span>
                  ) : null}
                </td>
                <td className="hidden px-3 @min-[560px]:table-cell">
                  <span className="block text-ink">{provider(o.managedBy)}</span>
                  {o.feedType ? (
                    <span className="block text-[13px] text-muted">
                      {feedTypeLabel(o.feedType)}
                    </span>
                  ) : null}
                </td>
                <td className="px-3 py-3">
                  {k.full ? (
                    <CopyText value={k.full} text={k.text} what={k.kind} />
                  ) : (
                    <span className="text-muted">—</span>
                  )}
                </td>
                <td className="hidden py-3 pr-4 pl-3 text-right text-[13px] text-muted sm:pr-5 lg:pr-7 @min-[720px]:table-cell">
                  {o.createdAt ? date(o.createdAt) : '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function BridgesTable({ bridges }: { bridges: EquityFeeds['bridges'] }) {
  return (
    <div className="@container -mx-4 sm:-mx-5 lg:-mx-7">
      <table className="w-full text-[14px]">
        <thead>
          <tr className="border-y border-rule bg-wash text-left text-[13px] text-muted">
            <th scope="col" className="py-3 pr-3 pl-4 font-medium sm:pl-5 lg:pl-7">
              Network
            </th>
            <th scope="col" className="hidden px-3 py-3 font-medium @min-[560px]:table-cell">
              Managed by
            </th>
            <th scope="col" className="px-3 py-3 font-medium">
              Contract
            </th>
            <th scope="col" className="py-3 pr-4 pl-3 text-right font-medium sm:pr-5 lg:pr-7">
              Routes
            </th>
          </tr>
        </thead>
        <tbody>
          {bridges.map((b) => {
            const dest = b.destinationNetworks.length;
            const x = xstockNetwork(b.network);
            return (
              <tr key={`${b.network}-${b.address}`} className="border-b border-rule last:border-0">
                <td className="py-3 pr-3 pl-4 sm:pl-5 lg:pl-7">
                  <span className="block font-medium text-ink">{label(b.network)}</span>
                  <span className="block text-[13px] text-muted @min-[560px]:hidden">
                    {provider(b.managedBy)}
                  </span>
                </td>
                <td className="hidden px-3 text-ink @min-[560px]:table-cell">
                  {provider(b.managedBy)}
                </td>
                <td className="px-3 py-3">
                  {x?.explorer ? (
                    <a
                      href={`${x.explorer}${b.address}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={b.address}
                      className="inline-flex min-h-11 items-center gap-1 font-mono text-[12px] text-muted underline-offset-2 hover:text-ink hover:underline sm:min-h-0"
                    >
                      {shortAddress(b.address)} <ExternalLink size={12} aria-hidden />
                    </a>
                  ) : (
                    <span title={b.address} className="font-mono text-[12px] text-muted">
                      {shortAddress(b.address)}
                    </span>
                  )}
                </td>
                <td className="py-3 pr-4 pl-3 text-right text-[13px] sm:pr-5 lg:pr-7">
                  <span className="text-ink">
                    {dest} {dest === 1 ? 'network' : 'networks'}
                  </span>
                  <span className="ml-auto block max-w-[28ch] text-muted">
                    {b.destinationNetworks.map(label).join(', ')}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
