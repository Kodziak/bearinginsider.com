import { DEX_LIQUIDITY_FLOOR_USD, DEX_RULE } from '@bearing/core';
import { AddressCell, Section, Tile, stamp } from '@/components/equities/issuer-asset';
import { MethodNote } from '@/components/method-note';
import { oldest } from '@/lib/as-of';
import { PREMIUM_MAX_GAP_MS, feeText, premiumText, priceText } from '@/lib/equity-price-rule';
import type { TokenPrices } from '@/lib/equity-prices';
import { chainLabel, usd } from '@/lib/format';

/**
 * Price of one token: the issuer's reference price, our DEX trading price where a pool passes the
 * liquidity rule, and the premium or discount between them when the rule allows one. Renders
 * nothing when the token has neither price.
 */
export function TokenPrice({ symbol, prices }: { symbol: string; prices: TokenPrices }) {
  const { ref, dex, pools, premium, dexRead } = prices;
  if (!ref && !dex) return null;
  const gapMin = PREMIUM_MAX_GAP_MS / 60_000;
  const subtitle = dex
    ? 'The issuer’s reference price and the price the token trades at in a Uniswap v3 pool we read, per token'
    : dexRead
      ? 'Only the issuer’s reference price: no Uniswap v3 pool we read for this token passes our liquidity rule, so there is no trading price and no premium'
      : 'The issuer’s reference price, per token';
  return (
    <Section title="Price" subtitle={subtitle}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {ref ? (
          <Tile
            label="Reference price"
            value={priceText(ref.value)}
            hint={`${ref.label}, per token${ref.shownAt ? `, as of ${stamp(ref.shownAt)}` : ''}. Not a trade.`}
          />
        ) : null}
        {dex ? (
          <Tile
            label="Trading price in a pool"
            value={priceText(dex.value)}
            hint={`Uniswap v3 on ${chainLabel(dex.chainId)}, ${dex.quoteSymbol} pool${dex.wrapped ? ' of the wrapped xStock, converted to one xStock' : ''}, block ${dex.block.toLocaleString('en-US')}, ${stamp(dex.at)}. ${dex.quoteSymbol} taken at $1.`}
          />
        ) : null}
        {dex && ref ? (
          <Tile
            label={
              premium.value === null
                ? 'Premium or discount'
                : premium.value >= 0
                  ? 'Premium'
                  : 'Discount'
            }
            value={premium.value === null ? 'Not computed' : premiumText(premium.value)}
            hint={
              premium.value === null
                ? `${premium.reason}.`
                : `Trading price ÷ reference − 1, as of ${stamp(premium.at)}, the older of the two.`
            }
          />
        ) : null}
      </div>
      {!dex && !ref ? null : !ref ? (
        <p className="mt-3 text-[13px] text-muted">
          {symbol}&apos;s issuer gives no price we read, so only the trading price is shown and no
          premium or discount.
        </p>
      ) : null}
      {pools.length ? (
        <div className="mt-5">
          <h3 className="text-[14px] font-medium text-ink">
            Pools that pass the rule, one per chain
          </h3>
          <ul className="mt-2 divide-y divide-rule rounded-2xl bg-tile px-4 text-[14px]">
            {pools.map((p) => (
              <li
                key={p.pool}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-0.5 py-2.5"
              >
                <span className="min-w-0">
                  <span className="block text-ink">
                    {chainLabel(p.chainId)}, {p.quoteSymbol} {feeText(p.fee)}
                    {p.wrapped ? ', wrapped xStock' : ''}
                  </span>
                  <AddressCell chainId={p.chainId} address={p.pool} explorerUrl={null} />
                </span>
                <span className="text-right font-mono text-[13px] tabular-nums">
                  {priceText(p.value)}
                  <span className="block font-sans text-[12px] text-muted">
                    {usd(p.quoteBalance)} {p.quoteSymbol} in the pool, {stamp(p.at)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <MethodNote
        summary={
          dex
            ? `A premium is shown only when both prices are within ${gapMin} minutes of each other and the underlying's exchange was in its regular session.`
            : `A trading price needs a Uniswap v3 pool with at least ${usd(DEX_LIQUIDITY_FLOOR_USD)} on each side.`
        }
        title="How prices are read"
        items={[
          {
            label: 'Reference price',
            text: "The issuer's own price per token: Backed's indicative quote for xStocks (fetched by us, the time shown is our fetch), Robinhood's token bid/ask midpoint, Coinbase's NAV. A reference, not a price anyone traded at.",
          },
          { label: 'Trading price', text: `Read on-chain by us. ${DEX_RULE}` },
          {
            label: 'Premium or discount',
            text: `Trading price ÷ reference price − 1, both per token, so the multiplier is already in both. Only when the two are at most ${gapMin} minutes apart, the underlying's exchange was in its regular session at both times (the session Backed's asset list gives, for Robinhood and Coinbase tokens the one of the xStock on the same stock), and the token is not halted. Otherwise both prices are shown and the reason is given.`,
          },
        ]}
        notes={[
          'Ondo gives no reference price we read, so Ondo tokens show a trading price at most.',
          'Weekends and holidays: the token can trade while the underlying is closed, so no premium is computed then.',
        ]}
      />
      {dex || ref ? (
        <p className="mt-2 text-[13px] text-muted">
          Prices as of {stamp(oldest(dex?.at, ref?.shownAt)) ?? 'an unknown time'}, the older of the
          two. Not investment advice.
        </p>
      ) : null}
    </Section>
  );
}
