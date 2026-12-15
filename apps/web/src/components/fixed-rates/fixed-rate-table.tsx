import Link from 'next/link';
import { Avatar, ChainTag } from '@/components/ui';
import { asOfLabel } from '@/lib/as-of';
import { chainLabel, date, initials, pct, signed, usd } from '@/lib/format';
import { daysLabel, type FixedRateListRow } from '@/lib/fixed-rates';

const TH = 'px-3 py-3 text-right font-medium whitespace-nowrap';
const TD = 'px-3 py-3.5 text-right font-mono whitespace-nowrap tabular-nums';
/** Columns drop by the card's own width, least important first; their facts fold into the name. */
const SHOW = {
  spread: 'hidden @min-[560px]:table-cell',
  expiry: 'hidden @min-[720px]:table-cell',
  liquidity: 'hidden @min-[880px]:table-cell',
  chain: 'hidden @min-[1040px]:table-cell',
} as const;

/** Spread over the T-bill: pine above it, muted at or below (DESIGN.md, where pine goes). */
function Spread({ pp }: { pp: number | null }) {
  if (pp === null) return <span className="text-faint">—</span>;
  return <span className={pp > 0 ? 'text-accent' : 'text-muted'}>{signed(pp, 2, ' pp')}</span>;
}

export function FixedRateTable({ rows }: { rows: FixedRateListRow[] }) {
  return (
    <div className="@container">
      <table className="w-full text-[14px]">
        <thead>
          <tr className="border-y border-rule bg-wash text-left text-[13px] text-muted">
            <th className="py-3 pr-3 pl-4 font-medium sm:pl-5 lg:pl-7">Principal token</th>
            <th className={`${TH} pr-4 sm:pr-5 @min-[560px]:pr-3`}>
              Fixed rate<span className="hidden @min-[560px]:inline"> to expiry</span>
            </th>
            <th className={`${TH} ${SHOW.spread} pr-4 sm:pr-5 @min-[720px]:pr-3`}>vs 3M T-bill</th>
            <th className={`${TH} ${SHOW.expiry} pr-4 sm:pr-5 @min-[880px]:pr-3`}>Expiry</th>
            <th className={`${TH} ${SHOW.liquidity} pr-4 sm:pr-5 @min-[1040px]:pr-3`}>
              Pool liquidity
            </th>
            <th className={`${SHOW.chain} py-3 pr-4 pl-3 font-medium sm:pr-5 lg:pr-7`}>Chain</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-rule last:border-0 hover:bg-wash">
              <td className="py-3.5 pr-3 pl-4 align-top sm:pl-5 lg:pl-7">
                <div className="flex items-start gap-3">
                  <Avatar text={initials(r.underlying)} src={r.logo} tone="soft" size={36} />
                  <div className="min-w-0">
                    <Link
                      href={`/fixed-rates/${r.id}`}
                      className="text-[15px] wrap-anywhere text-ink hover:underline"
                    >
                      {r.market.ptSymbol ?? 'PT'}
                    </Link>
                    <span className="mt-0.5 block text-[13px] wrap-anywhere text-muted">
                      {r.underlying}, redeems in {r.assetSymbol}
                      {r.tracked ? (
                        <>
                          {' · '}
                          <Link
                            href={`/vaults/${r.tracked.slug}`}
                            className="underline-offset-2 hover:underline"
                          >
                            {r.tracked.name} on Bearing
                          </Link>
                        </>
                      ) : null}
                      <span className="@min-[1040px]:hidden"> · {chainLabel(r.chainId)}</span>
                    </span>
                    <span className="mt-0.5 block text-[12px] text-faint tabular-nums @min-[720px]:hidden">
                      Expires {date(r.expiryIso, { year: 'numeric' })}, {daysLabel(r.daysLeft)}
                    </span>
                    <span className="mt-0.5 block text-[12px] text-faint tabular-nums @min-[880px]:hidden">
                      {usd(r.liquidityUsd)} pool liquidity
                    </span>
                  </div>
                </div>
              </td>
              <td className={`${TD} pr-4 align-top sm:pr-5 @min-[560px]:pr-3`}>
                <span className="text-ink">{pct(r.fixedRate)}</span>
                <span className="mt-0.5 block text-[12px] @min-[560px]:hidden">
                  <Spread pp={r.spreadPp} />
                </span>
              </td>
              <td className={`${TD} ${SHOW.spread} pr-4 align-top sm:pr-5 @min-[720px]:pr-3`}>
                <Spread pp={r.spreadPp} />
              </td>
              <td className={`${TD} ${SHOW.expiry} pr-4 align-top sm:pr-5 @min-[880px]:pr-3`}>
                <span className="text-ink">{date(r.expiryIso, { year: 'numeric' })}</span>
                <span className="mt-0.5 block text-[12px] text-muted">{daysLabel(r.daysLeft)}</span>
              </td>
              <td className={`${TD} ${SHOW.liquidity} pr-4 align-top sm:pr-5 @min-[1040px]:pr-3`}>
                <span className="text-ink">{usd(r.liquidityUsd)}</span>
                <span className="mt-0.5 block text-[12px] text-muted">
                  as of {asOfLabel(r.liquidityAt)}
                </span>
              </td>
              <td className={`${SHOW.chain} py-3.5 pr-4 pl-3 align-top sm:pr-5 lg:pr-7`}>
                <ChainTag label={chainLabel(r.chainId)} chainId={r.chainId} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
