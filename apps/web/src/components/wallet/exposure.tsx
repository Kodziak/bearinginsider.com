import Link from 'next/link';
import { Progress } from '@/components/ui';
import { pct, usd } from '@/lib/format';
import type { Exposure, ExposureDimension, ExposureRow } from '@/lib/wallet-exposure';

const TITLE: Record<Exclude<ExposureDimension, 'underlying'>, string> = {
  category: 'Category',
  denomination: 'Unit',
  chain: 'Chain',
  provider: 'Provider',
  curator: 'Curator',
};

/** Rows past this many fold into one "other" row, so a list still sums to the total. */
const MAX_ROWS = 12;

function fold(rows: ExposureRow[], total: number): ExposureRow[] {
  if (rows.length <= MAX_ROWS) return rows;
  const head = rows.slice(0, MAX_ROWS - 1);
  const rest = rows.slice(MAX_ROWS - 1);
  const sum = rest.reduce((s, r) => s + r.usd, 0);
  return [
    ...head,
    {
      key: 'other',
      label: `${rest.length} more, under ${pct(rest[0]!.share)} each`,
      href: null,
      usd: sum,
      share: total > 0 ? sum / total : 0,
    },
  ];
}

function Rows({ rows, total }: { rows: ExposureRow[]; total: number }) {
  return (
    <ul className="flex flex-col">
      {fold(rows, total).map((r) => (
        <li
          key={r.key}
          className="flex items-center gap-3 border-b border-rule py-2 text-[14px] last:border-0"
        >
          <span className="min-w-0 flex-1 wrap-anywhere">
            {r.href ? (
              <Link href={r.href} className="text-ink hover:underline">
                {r.label}
              </Link>
            ) : (
              <span className="text-ink">{r.label}</span>
            )}
          </span>
          <span className="hidden sm:inline-flex">
            <Progress value={r.share} />
          </span>
          <span className="w-12 shrink-0 text-right font-mono text-[13px] text-muted tabular-nums">
            {r.share > 0 && r.share < 0.005 ? '<1%' : pct(r.share, 0)}
          </span>
          <span className="w-24 shrink-0 text-right font-mono text-[13px] text-ink tabular-nums">
            {r.usd > 0 && r.usd < 1 ? '<$1' : usd(r.usd)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The priced positions grouped six ways; each list sums to the same total. */
export function ExposureGrid({ exposure }: { exposure: Exposure }) {
  const { total } = exposure;
  return (
    <div className="flex flex-col gap-6 px-4 pb-5 sm:px-5 lg:px-7 lg:pb-6">
      <div className="grid grid-cols-1 gap-x-8 gap-y-6 md:grid-cols-2 xl:grid-cols-3">
        {(Object.keys(TITLE) as (keyof typeof TITLE)[]).map((d) => (
          <div key={d}>
            <h3 className="mb-1 text-[14px] font-medium text-ink">{TITLE[d]}</h3>
            <Rows rows={exposure.by[d]} total={total} />
          </div>
        ))}
      </div>
      <div>
        <h3 className="text-[14px] font-medium text-ink">What the products hold</h3>
        <p className="mt-0.5 mb-1 text-[13px] text-muted">
          Look-through where our data breaks a product down: a Morpho vault’s market allocations
          (its idle assets as their own row) and a Nest or Ember vault’s shares of other vaults of
          the same provider listed here, each in proportion to this address’s position. A product we
          cannot break down stays as one row under its own name.
        </p>
        <Rows rows={exposure.by.underlying} total={total} />
      </div>
    </div>
  );
}
