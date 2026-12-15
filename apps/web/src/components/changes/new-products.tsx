import Link from 'next/link';
import { Avatar } from '@/components/ui';
import type { NewProduct } from '@/lib/changes';
import { date, initials, pct, PROVIDER_NAME, usd } from '@/lib/format';
import { productLogo } from '@/lib/logos';

const TH = 'px-3 py-3 font-medium whitespace-nowrap';

export function NewProducts({
  rows,
  curators,
}: {
  rows: NewProduct[];
  curators: Record<string, string | null>;
}) {
  return (
    // No sideways scroll: TVL folds under the APY; live since and basis fold into the name cell.
    <div className="@container">
      <table className="w-full text-[14px]">
        <thead>
          <tr className="border-y border-rule bg-wash text-left text-[13px] text-muted">
            <th scope="col" className={`${TH} pr-3 pl-4 sm:pl-5 lg:pl-7`}>
              Product
            </th>
            <th scope="col" className={`${TH} hidden @min-[600px]:table-cell`}>
              Live since
            </th>
            <th scope="col" className={`${TH} hidden @min-[760px]:table-cell`}>
              Basis
            </th>
            <th scope="col" className={`${TH} hidden text-right @min-[440px]:table-cell`}>
              TVL
            </th>
            <th scope="col" className={`${TH} text-right lg:pr-7`}>
              APY
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.slug} className="group border-b border-rule last:border-0 hover:bg-wash">
              <td className="py-3 pr-3 pl-4 sm:pl-5 lg:pl-7">
                <Link href={`/vaults/${r.slug}`} className="flex min-w-0 items-center gap-3">
                  <Avatar
                    text={initials(r.name)}
                    src={productLogo({
                      slug: r.slug,
                      provider: r.provider,
                      curator: curators[r.slug] ?? null,
                    })}
                    tone="soft"
                    size={28}
                  />
                  <span className="min-w-0">
                    <span className="block font-medium wrap-anywhere text-ink">{r.name}</span>
                    <span className="block text-[12px] text-muted">
                      {PROVIDER_NAME[r.provider] ?? r.provider}
                    </span>
                    <span className="block text-[12px] text-muted @min-[600px]:hidden">
                      Live since {date(r.since)}
                    </span>
                    <span className="block text-[12px] text-muted @min-[760px]:hidden">
                      {r.basis}
                    </span>
                  </span>
                </Link>
              </td>
              <td className="hidden px-3 whitespace-nowrap tabular-nums @min-[600px]:table-cell">
                {date(r.since)}
              </td>
              <td className="hidden px-3 text-[13px] text-muted @min-[760px]:table-cell">
                {r.basis}
              </td>
              <td className="hidden px-3 text-right font-mono whitespace-nowrap tabular-nums @min-[440px]:table-cell">
                {usd(r.tvlUsd)}
              </td>
              <td className="px-3 text-right font-mono whitespace-nowrap tabular-nums lg:pr-7">
                {pct(r.apy)}
                {r.method ? (
                  <span className="block font-sans text-[12px] text-muted">{r.method}</span>
                ) : null}
                <span className="block text-[12px] text-muted @min-[440px]:hidden">
                  {usd(r.tvlUsd)}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
