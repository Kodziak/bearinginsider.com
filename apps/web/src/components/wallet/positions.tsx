import Link from 'next/link';
import { HoverTip } from '@/components/hover-tip';
import { Avatar, ChainTag, Pill } from '@/components/ui';
import {
  CHAIN_SHORT,
  date,
  EXPLORER,
  initials,
  num,
  pct,
  PROVIDER_NAME,
  shortAddress,
  usd,
} from '@/lib/format';
import { asOfLabel, isStale } from '@/lib/as-of';
import { NET_APY_METHOD_LABEL, NET_APY_METHOD_NOTE } from '@/lib/house-apy';
import type { WalletPosition, WalletTransfer } from '@/lib/wallet';

/** A value whose oldest input is older than this shows its date in the stale tone. */
const STALE_MS = 2 * 86_400_000;

const th = 'whitespace-nowrap px-3 py-3 font-medium';

const APY_SOURCE: Record<string, string> = {
  'nav-30d': 'annualised 30-day NAV change',
  'accountable-api': 'net APY as the Accountable API reports it',
  'morpho-api': 'Morpho API net APY',
  'morpho-onchain': 'realized 30-day share-price APY, read on-chain',
  'share-price-7d': 'annualised 7-day share price change',
  'share-price-30d': 'annualised 30-day share price change',
  'lagoon-api': 'Lagoon 30-day share-price rate, compounded',
  'euler-api': 'supply rate now, from the interest rate model',
  'upshift-api': 'Upshift realised APY over its default window',
  'nest-api': 'Realised 30d APY from Nest’s daily share price',
  'ember-api': 'Realised 30d APY from Ember’s daily share price',
  'wildcat-onchain': 'Rate the borrower set, compounded over a year, read from the market contract',
  'tydro-pool': 'pool variable supply rate, without incentives',
};

const time = (iso: string) => `${iso.slice(0, 16).replace('T', ' ')} UTC`;

export function PositionsTable({ positions, now }: { positions: WalletPosition[]; now: number }) {
  return (
    // No sideways scroll: columns drop by the card's width (the caller's wrapper is the @container)
    // and what they held moves into the muted lines under the product name and the value.
    <table className="w-full text-[14px]">
      <thead>
        <tr className="border-y border-rule bg-wash text-left text-[13px] text-muted">
          <th className="py-3 pr-3 pl-4 font-medium whitespace-nowrap sm:pl-5 lg:pl-7">Product</th>
          <th className={`${th} hidden @min-[1100px]:table-cell`}>Provider</th>
          <th className={`${th} hidden @min-[1100px]:table-cell`}>Chain</th>
          <th className={`${th} hidden text-right @min-[560px]:table-cell`}>Balance</th>
          <th className={`${th} text-right`}>Value</th>
          <th className={`${th} hidden text-right @min-[640px]:table-cell`}>APY</th>
          <th className={`${th} hidden @min-[900px]:table-cell`}>Exit</th>
          <th className={`${th} hidden text-right @min-[900px]:table-cell`}>Share of supply</th>
          <th className={`${th} hidden @min-[1100px]:table-cell`}>First received</th>
          <th className={`${th} hidden text-right @min-[1400px]:table-cell`}>Minted</th>
          <th className={`${th} hidden text-right @min-[1400px]:table-cell`}>Received</th>
          <th className={`${th} hidden text-right @min-[1400px]:table-cell`}>Burned</th>
          <th className={`${th} hidden pr-4 text-right lg:pr-7 @min-[1400px]:table-cell`}>
            Sent or redeemed
          </th>
        </tr>
      </thead>
      <tbody>
        {positions.map((p) => {
          const bal = num(p.balance, p.balance < 1 ? 6 : 2);
          const share =
            p.supplyShare === null ? '—' : p.supplyShare < 0.0001 ? '<0.01%' : pct(p.supplyShare);
          return (
            <tr key={p.key} className="group border-b border-rule last:border-0 hover:bg-wash">
              <td className="py-3.5 pr-3 pl-4 align-top sm:pl-5 lg:pl-7">
                <Link
                  href={p.href}
                  className="inline-flex items-center gap-2 font-medium wrap-anywhere text-ink hover:underline"
                >
                  <Avatar text={initials(p.name)} src={p.logo} tone="soft" size={20} />
                  {p.name}
                </Link>
                {p.backfill !== null ? (
                  <span className="ml-2">
                    <Pill tone="stale">Backfilling {pct(p.backfill, 0)}</Pill>
                  </span>
                ) : null}
                <span className="block text-[13px] text-muted @min-[1100px]:hidden">
                  {PROVIDER_NAME[p.provider] ?? p.provider} ·{' '}
                  {CHAIN_SHORT[p.chainId] ?? String(p.chainId)}
                </span>
                <span className="block text-[13px] text-muted tabular-nums @min-[900px]:hidden">
                  {p.supplyShare === null ? '' : `${share} of supply · `}Exit{' '}
                  {p.exit ? p.exit.label.toLowerCase() : 'not on record'}
                </span>
                <span className="block text-[13px] text-muted tabular-nums @min-[1100px]:hidden">
                  {p.firstReceived ? `First received ${date(p.firstReceived)}` : null}
                </span>
                {p.source === 'indexed' ? (
                  <span className="block text-[12px] text-muted tabular-nums @min-[1400px]:hidden">
                    Minted {p.minted === null ? '—' : num(p.minted, 2)} · Received{' '}
                    {p.received === null ? '—' : num(p.received, 2)} · Burned{' '}
                    {p.burned === null ? '—' : num(p.burned, 2)} · Sent or redeemed{' '}
                    {p.sent === null ? '—' : num(p.sent, 2)}
                  </span>
                ) : null}
              </td>
              <td className="hidden px-3 py-3.5 align-top text-ink @min-[1100px]:table-cell">
                {PROVIDER_NAME[p.provider] ?? p.provider}
              </td>
              <td className="hidden px-3 py-3.5 align-top @min-[1100px]:table-cell">
                <ChainTag label={CHAIN_SHORT[p.chainId] ?? String(p.chainId)} chainId={p.chainId} />
              </td>
              <td className="hidden px-3 py-3.5 text-right align-top font-mono whitespace-nowrap tabular-nums @min-[560px]:table-cell">
                {bal}
                {p.readAt ? (
                  <span
                    className="block font-sans text-[12px] text-faint"
                    title={`On-chain balanceOf at ${time(p.readAt)}`}
                  >
                    balanceOf at {time(p.readAt).slice(11)}
                  </span>
                ) : null}
              </td>
              <td className="px-3 py-3.5 text-right align-top font-mono whitespace-nowrap tabular-nums">
                {p.usd === null ? (
                  <>
                    <span className="text-faint">—</span>
                    {p.usdNote ? (
                      <span className="ml-auto block max-w-[200px] font-sans text-[12px] text-muted">
                        {p.usdNote}
                      </span>
                    ) : null}
                  </>
                ) : (
                  <span title={p.valueBasis ?? undefined}>{usd(p.usd, { compact: false })}</span>
                )}
                {p.valueAsOf ? (
                  <span
                    className={`block font-sans text-[12px] ${isStale(p.valueAsOf, now, STALE_MS) ? 'text-stale' : 'text-faint'}`}
                  >
                    Value as of {asOfLabel(p.valueAsOf)}
                  </span>
                ) : null}
                <span className="block font-sans text-[12px] whitespace-normal text-muted @min-[560px]:hidden">
                  {bal}
                  {p.readAt ? ` · balanceOf at ${time(p.readAt).slice(11)}` : ''}
                </span>
                <span className="block font-sans text-[12px] whitespace-normal text-muted @min-[640px]:hidden">
                  {p.apy === null
                    ? 'No APY'
                    : `${pct(p.apy)} APY${p.apyMethod ? ` (${NET_APY_METHOD_LABEL[p.apyMethod]})` : ''}`}
                </span>
              </td>
              <td
                className="hidden px-3 py-3.5 text-right align-top font-mono whitespace-nowrap tabular-nums @min-[640px]:table-cell"
                title={
                  p.apySource ? `Reported: ${APY_SOURCE[p.apySource] ?? p.apySource}` : undefined
                }
              >
                {p.apy === null ? <span className="text-faint">—</span> : pct(p.apy)}
                {p.apyMethod ? (
                  <span className="mt-1 flex justify-end font-sans">
                    <HoverTip
                      align="end"
                      ariaLabel={`${NET_APY_METHOD_LABEL[p.apyMethod]}: ${NET_APY_METHOD_NOTE[p.apyMethod]}`}
                      trigger={<Pill tone="muted">{NET_APY_METHOD_LABEL[p.apyMethod]}</Pill>}
                      content={NET_APY_METHOD_NOTE[p.apyMethod]}
                    />
                  </span>
                ) : null}
              </td>
              <td className="hidden px-3 py-3.5 align-top text-ink @min-[900px]:table-cell">
                {p.exit ? (
                  <span title={p.exit.basis ?? undefined}>{p.exit.label}</span>
                ) : (
                  <span className="text-faint">Not on record</span>
                )}
                {p.exit?.basis ? (
                  <span className="block min-w-[180px] text-[12px] text-muted">{p.exit.basis}</span>
                ) : null}
              </td>
              <td className="hidden px-3 py-3.5 text-right align-top font-mono whitespace-nowrap tabular-nums @min-[900px]:table-cell">
                {share}
              </td>
              <td className="hidden px-3 py-3.5 align-top text-muted tabular-nums @min-[1100px]:table-cell">
                {p.firstReceived ? date(p.firstReceived) : '—'}
              </td>
              <td className="hidden px-3 py-3.5 text-right align-top font-mono whitespace-nowrap text-muted tabular-nums @min-[1400px]:table-cell">
                {p.minted === null ? '—' : num(p.minted, 2)}
              </td>
              <td className="hidden px-3 py-3.5 text-right align-top font-mono whitespace-nowrap text-muted tabular-nums @min-[1400px]:table-cell">
                {p.received === null ? '—' : num(p.received, 2)}
              </td>
              <td className="hidden px-3 py-3.5 text-right align-top font-mono whitespace-nowrap text-muted tabular-nums @min-[1400px]:table-cell">
                {p.burned === null ? '—' : num(p.burned, 2)}
              </td>
              <td className="hidden px-3 py-3.5 pr-4 text-right align-top font-mono whitespace-nowrap text-muted tabular-nums lg:pr-7 @min-[1400px]:table-cell">
                {p.sent === null ? '—' : num(p.sent, 2)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const KIND: Record<WalletTransfer['kind'], string> = {
  mint: 'Minted',
  burn: 'Burned',
  in: 'Received',
  out: 'Sent or redeemed',
};

export function TransfersTable({ transfers }: { transfers: WalletTransfer[] }) {
  return (
    <table className="w-full text-[14px]">
      <thead>
        <tr className="border-y border-rule bg-wash text-left text-[13px] text-muted">
          <th className="py-3 pr-3 pl-4 font-medium whitespace-nowrap sm:pl-5 lg:pl-7">Date</th>
          <th className={`${th} hidden @min-[640px]:table-cell`}>Product</th>
          <th className={`${th} hidden @min-[640px]:table-cell`}>Chain</th>
          <th className={th}>Type</th>
          <th className={`${th} text-right`}>Amount</th>
          <th className={`${th} hidden @min-[900px]:table-cell`}>Counterparty</th>
          <th className={`${th} hidden pr-4 lg:pr-7 @min-[900px]:table-cell`}>Transaction</th>
        </tr>
      </thead>
      <tbody>
        {transfers.map((t) => {
          const counterparty = t.counterparty ? (
            <Link href={`/address/${t.counterparty}`} className="hover:text-accent hover:underline">
              {shortAddress(t.counterparty)}
            </Link>
          ) : (
            '—'
          );
          const tx = EXPLORER[t.chainId] ? (
            <a
              href={`${EXPLORER[t.chainId]!.replace('/address/', '/tx/')}${t.txHash}`}
              target="_blank"
              rel="noreferrer"
              className="text-accent hover:underline"
            >
              {shortAddress(t.txHash)}
            </a>
          ) : (
            shortAddress(t.txHash)
          );
          return (
            <tr
              key={`${t.chainId}:${t.txHash}:${t.at}:${t.amount}:${t.kind}`}
              className="group border-b border-rule last:border-0"
            >
              <td className="py-3 pr-3 pl-4 align-top sm:pl-5 lg:pl-7" title={t.at}>
                <span className="text-muted tabular-nums">{date(t.at)}</span>
                <span className="block text-[13px] wrap-anywhere @min-[640px]:hidden">
                  <Link href={t.href} className="text-ink hover:underline">
                    {t.name}
                  </Link>
                  <span className="text-muted">
                    {' · '}
                    {CHAIN_SHORT[t.chainId] ?? String(t.chainId)}
                  </span>
                </span>
                <span className="block font-mono text-[12px] text-muted @min-[900px]:hidden">
                  {counterparty} · {tx}
                </span>
              </td>
              <td className="hidden px-3 py-3 align-top wrap-anywhere @min-[640px]:table-cell">
                <Link
                  href={t.href}
                  className="inline-flex items-center gap-2 text-ink hover:underline"
                >
                  <Avatar text={initials(t.name)} src={t.logo} tone="soft" size={20} />
                  {t.name}
                </Link>
              </td>
              <td className="hidden px-3 py-3 align-top @min-[640px]:table-cell">
                <ChainTag label={CHAIN_SHORT[t.chainId] ?? String(t.chainId)} chainId={t.chainId} />
              </td>
              <td className="px-3 py-3 align-top text-ink">{KIND[t.kind]}</td>
              <td className="px-3 py-3 text-right align-top font-mono whitespace-nowrap tabular-nums">
                {num(t.amount, t.amount < 1 ? 6 : 2)}
              </td>
              <td className="hidden px-3 py-3 align-top font-mono text-[13px] whitespace-nowrap text-muted @min-[900px]:table-cell">
                {counterparty}
              </td>
              <td className="hidden px-3 py-3 pr-4 align-top font-mono text-[13px] whitespace-nowrap lg:pr-7 @min-[900px]:table-cell">
                {tx}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
