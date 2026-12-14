import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { MARKET_FLOOR_USD } from '@/components/markets/format';
import { MiniPair } from '@/components/markets/token-pair';
import { TokenMark } from '@/components/token-mark';
import { Card, CardHeader, ChainTag, Pill } from '@/components/ui';
import { CHAIN_SHORT, date, pct, usd } from '@/lib/format';
import type { EulerUse } from '@/lib/vault-usage';
import type { CollateralUse } from '@/lib/vault';

const asOf = (iso: string | null) => (iso ? date(iso) : 'unknown');

/** A market this vault supplies to, linked to our own market page. */
export interface SupplyLink {
  href: string;
  label: string;
  /** Share of the vault's assets, ratio. */
  share: number;
  /** The market is not tracked here, so the link opens it on the venue's own site. */
  external?: boolean;
}

/**
 * Where this product is used: the lending markets that accept its token as collateral (Morpho
 * markets with their LLTV and borrow APY, Tydro reserves with LTV and liquidation threshold, Euler
 * vaults with their borrow LTV), the markets the vault itself supplies to, and a link to the
 * leveraged-yield view. Facts only; the section is hidden when there is nothing to show.
 */
export function WhereUsed({
  use,
  euler,
  eulerAt,
  supplies,
  suppliesAsOf,
  symbol,
  morphoStale,
  morphoAsOf,
  leverage,
}: {
  use: CollateralUse;
  euler: EulerUse[];
  eulerAt: string | null;
  supplies: SupplyLink[];
  /** As-of of the allocation figures, ISO. */
  suppliesAsOf: string | null;
  symbol: string;
  /** The Morpho snapshot is older than the staleness bound. */
  morphoStale: boolean;
  morphoAsOf: string | null;
  /** Leverage rows exist for this product. */
  leverage: boolean;
}) {
  if (
    use.morpho.length === 0 &&
    use.tydro.length === 0 &&
    euler.length === 0 &&
    supplies.length === 0
  )
    return null;
  return (
    <Card className="p-4 sm:p-5 lg:p-7">
      <CardHeader
        title="Where this is used"
        subtitle={`Lending markets that accept ${symbol} as collateral and the markets this vault supplies to, from each venue's own data.`}
        aside={
          leverage ? (
            <Link
              href={`/leveraged-yield?q=${encodeURIComponent(symbol)}`}
              className="inline-flex min-h-11 shrink-0 items-center text-[13px] text-accent hover:underline lg:min-h-0"
            >
              Looping this token
            </Link>
          ) : null
        }
      />
      {supplies.length > 0 ? (
        <div className="mt-4">
          <h3 className="text-[13px] font-normal text-muted">
            Markets this vault supplies to
            {suppliesAsOf ? (
              <span className="text-faint"> · as of {date(suppliesAsOf)}</span>
            ) : null}
          </h3>
          <ul className="mt-1">
            {supplies.map((x) => (
              <li
                key={x.href}
                className="flex min-h-11 items-center justify-between gap-3 border-b border-rule text-[13px] last:border-b-0"
              >
                {x.external ? (
                  <a
                    href={x.href}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 py-2 wrap-anywhere text-accent hover:underline"
                  >
                    {x.label} <ExternalLink size={12} />
                  </a>
                ) : (
                  <Link href={x.href} className="py-2 wrap-anywhere text-accent hover:underline">
                    {x.label}
                  </Link>
                )}
                <span className="font-mono text-muted tabular-nums">{pct(x.share, 1)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {use.morpho.length > 0 || use.tydro.length > 0 || euler.length > 0 ? (
        <h3 className="mt-5 text-[13px] font-normal text-muted">Accepted as collateral</h3>
      ) : null}
      {use.morpho.length > 0 ? (
        <div className="@container mt-4">
          <table className="w-full text-[13px] tabular-nums">
            <thead>
              <tr className="border-b border-rule text-left text-[12px] text-muted">
                <th scope="col" className="py-2 pr-3 font-normal whitespace-nowrap">
                  Morpho market
                </th>
                <th
                  scope="col"
                  className="hidden py-2 pr-3 font-normal whitespace-nowrap @min-[560px]:table-cell"
                >
                  Chain
                </th>
                <th
                  scope="col"
                  className="hidden py-2 pr-3 text-right font-normal whitespace-nowrap @min-[400px]:table-cell"
                >
                  LLTV
                </th>
                <th
                  scope="col"
                  className="hidden py-2 pr-3 text-right font-normal whitespace-nowrap @min-[480px]:table-cell"
                >
                  Borrow APY
                </th>
                <th scope="col" className="py-2 text-right font-normal whitespace-nowrap">
                  Supplied
                </th>
              </tr>
            </thead>
            <tbody>
              {use.morpho.map((m) => (
                <tr key={m.id} className="border-b border-rule last:border-b-0">
                  <th scope="row" className="py-2.5 pr-3 text-left font-normal">
                    <Link
                      href={`/markets/${m.id}`}
                      className="inline-flex min-h-11 items-center gap-2 text-accent hover:underline lg:min-h-0"
                    >
                      <MiniPair
                        chainId={m.chainId}
                        tokens={{ loan: m.loanAddress, collateral: m.collateralAddress }}
                        collateralSymbol={m.collateral}
                        loanSymbol={m.loan}
                      />
                      {m.collateral} / {m.loan}
                    </Link>
                    <span className="flex flex-wrap gap-x-3 text-[12px] text-muted">
                      <span className="@min-[560px]:hidden">
                        {CHAIN_SHORT[m.chainId] ?? String(m.chainId)}
                      </span>
                      <span className="@min-[400px]:hidden">LLTV {pct(m.lltv, 1)}</span>
                      <span className="@min-[480px]:hidden">
                        Borrow APY {m.small ? '—' : pct(m.borrowApy)}
                      </span>
                    </span>
                  </th>
                  <td className="hidden py-2.5 pr-3 @min-[560px]:table-cell">
                    <ChainTag
                      label={CHAIN_SHORT[m.chainId] ?? String(m.chainId)}
                      chainId={m.chainId}
                    />
                  </td>
                  <td className="hidden py-2.5 pr-3 text-right font-mono whitespace-nowrap @min-[400px]:table-cell">
                    {pct(m.lltv, 1)}
                  </td>
                  <td className="hidden py-2.5 pr-3 text-right font-mono whitespace-nowrap @min-[480px]:table-cell">
                    {m.small ? '—' : pct(m.borrowApy)}
                  </td>
                  <td className="py-2.5 text-right font-mono whitespace-nowrap">
                    {usd(m.supplyUsd)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {use.tydro.length > 0 ? (
        <div className="@container mt-5">
          <table className="w-full text-[13px] tabular-nums">
            <thead>
              <tr className="border-b border-rule text-left text-[12px] text-muted">
                <th scope="col" className="py-2 pr-3 font-normal whitespace-nowrap">
                  Tydro reserve
                </th>
                <th
                  scope="col"
                  className="hidden py-2 pr-3 font-normal whitespace-nowrap @min-[640px]:table-cell"
                >
                  Chain
                </th>
                <th
                  scope="col"
                  className="hidden py-2 pr-3 text-right font-normal whitespace-nowrap @min-[400px]:table-cell"
                >
                  LTV
                </th>
                <th
                  scope="col"
                  className="hidden py-2 pr-3 text-right font-normal whitespace-nowrap @min-[520px]:table-cell"
                >
                  Liquidation threshold
                </th>
                <th scope="col" className="py-2 text-right font-normal whitespace-nowrap">
                  Supplied
                </th>
              </tr>
            </thead>
            <tbody>
              {use.tydro.map((r) => (
                <tr key={r.id} className="border-b border-rule last:border-b-0">
                  <th scope="row" className="py-2.5 pr-3 text-left font-normal">
                    <Link
                      href={`/markets/aave/${r.id}`}
                      className="inline-flex min-h-11 items-center gap-2 wrap-anywhere text-accent hover:underline lg:min-h-0"
                    >
                      <TokenMark chain={r.chainId} address={r.asset} symbol={r.symbol} size={20} />
                      {r.symbol}
                      {r.frozen ? <Pill tone="stale">Frozen</Pill> : null}
                      {r.paused ? <Pill tone="stale">Paused</Pill> : null}
                    </Link>
                    <span className="flex flex-wrap gap-x-3 text-[12px] text-muted">
                      <span className="@min-[640px]:hidden">
                        {CHAIN_SHORT[r.chainId] ?? String(r.chainId)}
                      </span>
                      <span className="@min-[400px]:hidden">LTV {pct(r.ltv, 1)}</span>
                      <span className="@min-[520px]:hidden">
                        Liquidation threshold {pct(r.liquidationThreshold, 1)}
                      </span>
                    </span>
                  </th>
                  <td className="hidden py-2.5 pr-3 @min-[640px]:table-cell">
                    <ChainTag
                      label={CHAIN_SHORT[r.chainId] ?? String(r.chainId)}
                      chainId={r.chainId}
                    />
                  </td>
                  <td className="hidden py-2.5 pr-3 text-right font-mono whitespace-nowrap @min-[400px]:table-cell">
                    {pct(r.ltv, 1)}
                  </td>
                  <td className="hidden py-2.5 pr-3 text-right font-mono whitespace-nowrap @min-[520px]:table-cell">
                    {pct(r.liquidationThreshold, 1)}
                  </td>
                  <td className="py-2.5 text-right font-mono whitespace-nowrap">
                    {usd(r.supplyUsd)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {euler.length > 0 ? (
        <div className="mt-5">
          <h4 className="text-[12px] font-normal text-muted">Euler lending vault</h4>
          <ul>
            {euler.map((e) => (
              <li
                key={e.slug}
                className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 border-b border-rule text-[13px] last:border-b-0"
              >
                <Link
                  href={`/vaults/${e.slug}`}
                  className="py-2 wrap-anywhere text-accent hover:underline"
                >
                  {e.name} <span className="text-muted">borrows {e.loan}</span>
                </Link>
                <span className="font-mono text-muted tabular-nums">
                  {CHAIN_SHORT[e.chainId] ?? e.chainId} · LTV {pct(e.borrowLtv, 1)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="mt-3 text-[12px] text-muted">
        {use.morpho.length > 0
          ? `Morpho markets: Morpho API, market state, as of ${asOf(morphoAsOf)}${morphoStale ? ' (older than 6 hours)' : ''}. A market under ${usd(MARKET_FLOOR_USD)} supplied shows no borrow APY. `
          : null}
        {use.tydro.length > 0
          ? `Tydro: on-chain reserve configuration (Aave v3 on Ink), as of ${asOf(use.tydroAt)}. A reserve has a loan-to-value and a liquidation threshold, not a market pair. `
          : null}
        {euler.length > 0 ? `Euler: Euler Data API, as of ${asOf(eulerAt)}.` : null}
      </p>
    </Card>
  );
}
