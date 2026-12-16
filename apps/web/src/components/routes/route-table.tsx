import Link from 'next/link';
import { HoverTip } from '@/components/hover-tip';
import { Avatar, ChainTag, Pill } from '@/components/ui';
import { asOfLabel, isStale } from '@/lib/as-of';
import { fitOf, type Route, type RouteKind } from '@/lib/asset-routes';
import { CHAIN_SHORT, initials, pct, usd } from '@/lib/format';

const th = 'whitespace-nowrap px-3 py-3 font-medium';
/** A row's inputs older than this show their date in the stale tone. */
const STALE_MS = 2 * 86_400_000;

const KIND_NAME: Record<RouteKind, string> = { vault: 'Vault', supply: 'Lending', loop: 'Loop' };

function Apy({ r }: { r: Route }) {
  if (r.apy === null) return <span className="text-faint">—</span>;
  return (
    <>
      {pct(r.apy)}
      {r.apyLabel ? (
        <span className="mt-1 flex justify-end font-sans">
          <HoverTip
            align="end"
            ariaLabel={`${r.apyLabel}: ${r.apyNote ?? ''}`}
            trigger={<Pill tone="muted">{r.apyLabel}</Pill>}
            content={r.apyNote}
          />
        </span>
      ) : null}
      {r.kind === 'loop' ? (
        <span className="mt-1 block font-sans text-[12px] text-muted">
          <span className="block">
            Collateral {r.collateralApy == null ? '—' : pct(r.collateralApy)}
          </span>
          <span className="block">Borrow {r.borrowApy == null ? '—' : pct(r.borrowApy)}</span>
        </span>
      ) : null}
    </>
  );
}

/** "0.4% of TVL", and whether it fits the stated room, as plain facts. */
function fitText(r: Route, amountUsd: number | null): string | null {
  const f = fitOf(r, amountUsd);
  const parts = [
    f.shareOfTvl === null
      ? null
      : `${f.shareOfTvl < 0.0001 ? '<0.01%' : pct(f.shareOfTvl)} of size`,
    f.fits === null ? null : f.fits ? 'within the room stated' : 'more than the room stated',
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

export function RouteTable({
  routes,
  amountUsd,
  now,
}: {
  routes: Route[];
  amountUsd: number | null;
  now: number;
}) {
  return (
    // No sideways scroll: columns drop by the card's width and fold into the route cell.
    <table className="w-full text-[14px]">
      <thead>
        <tr className="border-y border-rule bg-wash text-left text-[13px] text-muted">
          <th className="py-3 pr-3 pl-4 font-medium whitespace-nowrap sm:pl-5 lg:pl-7">Route</th>
          <th className={`${th} hidden @min-[1000px]:table-cell`}>Chain</th>
          <th className={`${th} text-right`}>APY</th>
          <th className={`${th} hidden @min-[820px]:table-cell`}>Exit</th>
          <th className={`${th} hidden text-right @min-[560px]:table-cell`}>Size</th>
          <th className={`${th} hidden text-right @max-[1240px]:lg:pr-7 @min-[1100px]:table-cell`}>
            Room
          </th>
          <th className={`${th} hidden pr-4 lg:pr-7 @min-[1240px]:table-cell`}>Source</th>
        </tr>
      </thead>
      <tbody>
        {routes.map((r) => {
          const fit = fitText(r, amountUsd);
          const stale = r.asOf !== null && isStale(r.asOf, now, STALE_MS);
          const asOf = r.asOf ? asOfLabel(r.asOf) : 'date not stated';
          const room =
            r.roomUsd === null
              ? 'No cap stated'
              : `${usd(r.roomUsd)} ${r.roomLabel ? r.roomLabel[0]!.toLowerCase() + r.roomLabel.slice(1) : ''}`;
          return (
            <tr key={r.id} className="border-b border-rule align-top last:border-0 hover:bg-wash">
              <td className="py-3.5 pr-3 pl-4 sm:pl-5 lg:pl-7">
                <Link
                  href={r.href}
                  className="inline-flex items-center gap-2 font-medium wrap-anywhere text-ink hover:underline"
                >
                  <Avatar text={initials(r.name)} src={r.logo} tone="soft" size={20} />
                  {r.name}
                </Link>
                <span className="block text-[13px] text-muted">
                  <span className="text-ink">{KIND_NAME[r.kind]}</span> · {r.detail}
                </span>
                {r.collateralOnly ? (
                  <span className="block text-[13px] text-muted">{r.collateralOnly}</span>
                ) : null}
                {r.unranked ? (
                  <span className="block text-[13px] text-stale">
                    Not ranked by APY: {r.unranked}
                  </span>
                ) : null}
                <span className="block text-[13px] text-muted tabular-nums @min-[1240px]:hidden">
                  <span className="@min-[1000px]:hidden">
                    {CHAIN_SHORT[r.chainId] ?? `Chain ${r.chainId}`}
                    {r.maxLtv != null ? `, max LTV ${pct(r.maxLtv, 0)}` : ''} ·{' '}
                  </span>
                  <span className="@min-[820px]:hidden">
                    Exit {r.exit ? r.exit.label.toLowerCase() : 'not on record'} ·{' '}
                  </span>
                  <span className="@min-[560px]:hidden">Size {usd(r.tvlUsd)} · </span>
                  <span className="@min-[1100px]:hidden">{room}</span>
                </span>
                {fit ? (
                  <span className="block text-[13px] text-ink tabular-nums">
                    Your amount: {fit}
                  </span>
                ) : null}
                <span
                  className={`block text-[12px] @min-[1240px]:hidden ${stale ? 'text-stale' : 'text-faint'}`}
                >
                  {r.source}, as of {asOf}
                </span>
              </td>
              <td className="hidden px-3 py-3.5 @min-[1000px]:table-cell">
                <ChainTag label={CHAIN_SHORT[r.chainId] ?? String(r.chainId)} chainId={r.chainId} />
                {r.maxLtv != null ? (
                  <span className="mt-1 block text-[12px] text-muted">
                    Max LTV {pct(r.maxLtv, 0)}
                  </span>
                ) : null}
              </td>
              <td className="px-3 py-3.5 text-right font-mono whitespace-nowrap tabular-nums">
                <Apy r={r} />
              </td>
              <td className="hidden px-3 py-3.5 text-ink @min-[820px]:table-cell">
                {r.exit ? r.exit.label : <span className="text-faint">Not on record</span>}
                {r.exit?.basis ? (
                  <span className="block text-[12px] text-muted">{r.exit.basis}</span>
                ) : null}
              </td>
              <td className="hidden px-3 py-3.5 text-right font-mono whitespace-nowrap tabular-nums @min-[560px]:table-cell">
                {usd(r.tvlUsd)}
              </td>
              <td className="hidden px-3 py-3.5 text-right font-mono tabular-nums @max-[1240px]:lg:pr-7 @min-[1100px]:table-cell">
                {r.roomUsd === null ? (
                  <span className="font-sans text-[13px] text-faint">No cap stated</span>
                ) : (
                  <>
                    {usd(r.roomUsd)}
                    <span className="block font-sans text-[12px] text-muted">{r.roomLabel}</span>
                  </>
                )}
              </td>
              <td className="hidden px-3 py-3.5 pr-4 text-[13px] lg:pr-7 @min-[1240px]:table-cell">
                <span className="text-muted">{r.source}</span>
                <span className={`block text-[12px] ${stale ? 'text-stale' : 'text-faint'}`}>
                  As of {asOf}
                </span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
