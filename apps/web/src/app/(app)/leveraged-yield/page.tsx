import type { Metadata } from 'next';
import { Suspense } from 'react';
import { LeverageTable } from '@/components/leverage/leverage-table';
import { PageHeader } from '@/components/page-header';
import { LeveragedSkeleton, LeverageTableSkeleton } from '@/components/skeletons/leveraged';
import { Card } from '@/components/ui';
import { ageText, isOld, utcStamp } from '@/components/markets/format';
import { usd } from '@/lib/format';
import { getLeverageData, MARKET_FLOOR_USD, type LeverageProtocol } from '@/lib/leverage';
import { PAGE_HEADS } from '@/lib/page-heads';
import { pageMetadata } from '@/lib/seo';

export const metadata: Metadata = pageMetadata({
  path: '/leveraged-yield',
  title: 'Leveraged yield loops: net APY by market and leverage',
  description:
    'Net APY of looping a yield token on Morpho, Euler, Aave, Spark, Compound and Curvance at the leverage you pick, with break-even rate and liquidation buffer.',
});

export default function LeveragedYieldPage() {
  return (
    <div className="mx-auto flex max-w-[1600px] flex-col gap-6">
      <PageHeader {...PAGE_HEADS.leveragedYield} exports={false} />
      <Suspense fallback={<LeveragedSkeleton />}>
        <Content />
      </Suspense>
    </div>
  );
}

async function Content() {
  const d = await getLeverageData();
  const h = d.hidden;
  const hiddenParts = [
    h.floor ? `${h.floor} under ${usd(MARKET_FLOOR_USD)} supplied or empty` : null,
    h.borrowUnknown
      ? `${h.borrowUnknown} with no USD price or borrow APY for the borrowed asset`
      : null,
    h.unit
      ? `${h.unit} pairing different units (for example BTC collateral against dollars)`
      : null,
    h.loanTracked ? `${h.loanTracked} borrowing another product we track` : null,
    h.disabled
      ? d.onchainSources.length
        ? `${h.disabled} pairs with a frozen, paused or inactive reserve or isolated collateral on the Aave style pools, Euler collaterals that cannot be borrowed against or whose LTV is ramping down, Compound collateral closed to new supply, or Curvance markets that are paused or past maturity and collateral closed to new posts or borrows`
        : `${h.disabled} Tydro pairs with a frozen, paused or inactive reserve, or Euler collaterals that cannot be borrowed against or whose LTV is ramping down`
      : null,
  ].filter(Boolean);
  const count = (p: LeverageProtocol) => d.rows.filter((r) => r.protocol === p).length;
  // A venue with no listed market is not offered as a count or a filter; the note below says why.
  const venues = (
    [
      ['Morpho', 'morpho'],
      ['Tydro', 'tydro'],
      ['Euler', 'euler'],
      ['Aave', 'aave'],
      ['SparkLend', 'spark'],
      ['Compound', 'compound'],
      ['Curvance', 'curvance'],
    ] as const
  )
    .map(([label, id]) => ({ label, id, count: count(id) }))
    .filter((v) => v.count > 0);
  const sources = [
    d.morphoAsOf ? { name: 'Morpho markets', at: d.morphoAsOf } : null,
    d.tydroAsOf && count('tydro') > 0 ? { name: 'Tydro', at: d.tydroAsOf } : null,
    d.eulerAsOf ? { name: 'Euler', at: d.eulerAsOf } : null,
    // Ethereum pools and Compound chains, each as of its own block, where a row is listed.
    ...d.onchainSources
      .filter((x) => d.rows.some((r) => r.asOf === x.asOf))
      .map((x) => ({ name: x.name, at: x.asOf })),
  ].filter((x) => x !== null);
  const stale = sources.filter((x) => isOld(x.at, d.now));
  // Only the "7-day average" borrow basis uses it, so it gets its own line, not the net APY warning.
  const oldAvg = d.morphoHistoryAt && isOld(d.morphoHistoryAt, d.now) ? d.morphoHistoryAt : null;
  // USD amounts only (available to borrow, max investment); net APY does not use prices.
  const oldPrices = d.morphoPricesAt && isOld(d.morphoPricesAt, d.now) ? d.morphoPricesAt : null;
  const hiddenTotal = h.floor + h.borrowUnknown + h.unit + h.loanTracked + h.disabled;

  return (
    <>
      <Card>
        <Suspense fallback={<LeverageTableSkeleton />}>
          <LeverageTable
            rows={d.rows}
            venues={venues.map((v) => `${v.label} ${v.count}`).join(', ')}
            notice={
              stale.length || oldAvg || oldPrices ? (
                <span className="text-stale">
                  {stale.length
                    ? `${stale.map((x) => `${x.name} as of ${utcStamp(x.at)}`).join('; ')}, not refreshed since. Net APY is as old as its oldest input.`
                    : null}
                  {stale.length && oldAvg ? ' ' : null}
                  {oldAvg
                    ? `Morpho 7-day borrow averages are as of ${utcStamp(oldAvg)}, not refreshed since.`
                    : null}
                  {(stale.length || oldAvg) && oldPrices ? ' ' : null}
                  {oldPrices
                    ? `Some Morpho USD amounts use token prices as of ${utcStamp(oldPrices)}; each row’s available-to-borrow tooltip gives its own price date.`
                    : null}
                </span>
              ) : !d.morphoAsOf ? (
                'No Morpho snapshot yet.'
              ) : null
            }
          />
        </Suspense>
        <p className="border-t border-rule px-4 py-3.5 text-[13px] leading-relaxed text-muted sm:px-5 lg:px-7">
          Source: market data from each platform, collateral yield from our product data. As of{' '}
          {sources.map((x, i) => (
            <span key={x.name}>
              {i > 0 ? ' · ' : ''}
              {x.name} {utcStamp(x.at)} ({ageText(x.at, d.now)})
            </span>
          ))}
          {d.morphoPricesAt
            ? ` · Morpho USD prices, oldest in use, ${utcStamp(d.morphoPricesAt)}`
            : null}
          .
        </p>
        {d.tydroAsOf && !d.rows.some((r) => r.protocol === 'tydro') ? (
          <p className="border-t border-rule px-4 py-3.5 text-[13px] text-muted sm:px-5 lg:px-7">
            No Tydro market is listed: none of its reserves that can be borrowed against has a
            collateral we track in the same unit. Avant&apos;s savkBTC and avkBTCx are Tydro earn
            products, not collateral reserves.
          </p>
        ) : null}
        {hiddenTotal > 0 ? (
          <p className="border-t border-rule px-4 py-3.5 text-[13px] text-muted sm:px-5 lg:px-7">
            <span className="font-mono text-ink tabular-nums">{hiddenTotal}</span> pairings not
            listed: {hiddenParts.join('; ')}.
            {h.untracked
              ? ` A further ${h.untracked} have collateral that is not one of our products, so we hold no collateral APY for them.`
              : ''}
          </p>
        ) : null}
      </Card>

      <section className="text-[13px] leading-relaxed text-muted">
        <h2 className="text-[14px] font-medium text-ink">Formula, sources and limits</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            Net APY on your own money ={' '}
            <span className="font-mono text-[12px] text-ink">
              L × collateral APY − (L − 1) × borrow APY
            </span>
            . L is the leverage you choose, from the control above the table or per row with the
            plus and minus buttons, capped at 1 ÷ (1 − max LTV), the most the market lets you
            borrow. Each row shows its own cap as max N×. At the cap the debt sits at the borrow
            limit, so a small fall in the collateral against the borrowed asset can liquidate it.
            The page leverage is in the address (lev=); row choices are not saved.
          </li>
          <li>
            Break-even borrow APY: the borrow APY at which net APY on your own money is 0 at the
            leverage shown,{' '}
            <span className="font-mono text-[12px] text-ink">collateral APY × L ÷ (L − 1)</span>. It
            moves with leverage and is not available at 1×.
          </li>
          <li>
            Morpho has one limit, the LLTV, which is both the borrow limit and the liquidation
            level, so max leverage there leaves no buffer. Tydro separates the two: max LTV is the
            most you can borrow, the liquidation threshold is higher. Tydro e-mode categories are
            used for collateral whose own LTV is 0, at the category LTV, and the row names the
            category. Euler does the same per collateral: the borrow LTV and the higher liquidation
            LTV the lending vault&apos;s governor set.
            {d.onchainSources.length
              ? ' The Aave v3 pools on Ethereum and SparkLend work like Tydro; their e-mode categories are also used where the category LTV is above the collateral’s own: one row per collateral and loan pair, at the highest LTV a category allows, and the row names the category. Isolated collateral is only paired with a loan the pool lets you borrow in isolation. On Compound v3 the borrow collateral factor is the limit and the liquidation collateral factor is higher. On Curvance the max LTV is the limit and liquidation starts higher; its paused and matured markets are not listed. A loop is always inside one pool, Comet or Curvance market.'
              : ''}
          </li>
          <li>
            Liquidation buffer = 1 − LTV used ÷ liquidation LTV, with LTV used = (L − 1) ÷ L: how
            far the collateral price can fall against the borrowed asset before liquidation. Max
            investment = available to borrow ÷ (L − 1).
          </li>
          <li>
            Collateral APY is trailing: the product&apos;s headline net APY (its window is in the
            cell tooltip), or its stored NAV or share price annualised over 7 or 30 days. It
            excludes incentives and points. On Tydro the supply APY the pool pays on the collateral
            is not added.
          </li>
          <li>
            Borrow APY: collateral APY is trailing, while the spot borrow rate is the rate at the
            market&apos;s snapshot, and many of these markets sit at 87 to 100% utilization where
            the rate moves fast. Where we store history we show the average beside spot (Morpho: 7
            days of hourly samples; Tydro: up to 30 days of on-chain reserve samples, time-weighted)
            and net APY uses the higher of the two; switch to spot only in the Borrow rate menu.
            Euler and any market without samples show spot only
            {d.onchainSources.length
              ? ', as do the Aave v3 pools on Ethereum, SparkLend, Compound and Curvance, whose history we do not store yet. Their rates are read on-chain like Tydro’s; Compound’s per-second rate is compounded to an APY (Compound’s app shows APR); Curvance’s is the rate model’s rate now, compounded every 10 minutes'
              : ''}
            . Rates exclude incentives. Morpho rates are computed from the verified adaptive curve,
            so a market on another rate model is not listed. Tydro rates are the pool&apos;s
            variable rate, read on-chain. Euler rates are the lending vault&apos;s current borrow
            APY from Euler&apos;s Data API, and available liquidity is the cash the vault holds,
            limited by its borrow cap.
          </li>
          <li>
            Worst drawdown is NAV-based: the largest peak-to-trough fall in the product&apos;s NAV
            or share price we store, with its dates and how many days of history that covers. 0.0%
            means no fall in that history, which on a short history says little. It is not a market
            price: a depeg on a secondary market does not show. A dash means fewer than two points.
          </li>
          <li>
            Ignored: swap and entry costs, rate changes, oracle and depeg risk, liquidation
            penalties, gas. Collateral and borrowed asset must be in the same unit; other pairings
            are counted above and not listed. Rows under $50K available to borrow, or whose net APY
            is not positive at the page leverage, are listed below the rest with the reason. Rows
            whose collateral has no APY for the chosen basis have no net APY and sit in their own
            group. Markets with under $1,000 available to borrow sit in a collapsed group at the
            end, not ranked: nobody can enter the loop there at the snapshot. Order inside each
            group follows the column you sort by and the page leverage, so a row does not move when
            you step its own leverage.
          </li>
          <li>
            Your amount: type the money you would put in, and each row shows the borrow it needs at
            the leverage shown, (L − 1) × your amount, against what is available to borrow. A row
            where it does not fit says so. The amount is kept in the address (amt=). It ignores
            borrow caps per user and price impact on entry.
          </li>
          <li>
            Exit terms come from contract reads (Avant cooldown, Midas instant redemption fee) or
            the issuer&apos;s API (Accountable term). Nest products show none: Nest&apos;s API
            states a redemption liquidity schedule, not exit terms. Eligibility and KYC are not
            verified for any product yet, so there is no permissionless filter.
          </li>
          <li>
            Nest (Plume) loops: the Morpho markets on Ethereum that take Nest tokens as collateral
            against USDC are listed like any other market, with the Nest product&apos;s own share
            price history behind collateral APY and drawdown. Max leverage here is 1 ÷ (1 − LLTV),
            7.14× at 86%; Plume&apos;s Loop page caps leverage lower (6.7× at 86%, 4.2× at 77%),
            uses Nest&apos;s own 30-day APY where we compute ours from the daily share price, and
            shows a &ldquo;live spread&rdquo; of that APY minus the borrow APY, so its figures
            differ from ours by method, not by market data. The same pairs on the Plume chain
            (98866) are not listed: Plume&apos;s page marks them position-only and winding down, and
            Morpho&apos;s API does not serve that chain (app.plume.org/loop, read Dec 15, 2026).
          </li>
        </ul>
      </section>
    </>
  );
}
