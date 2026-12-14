'use client';

import Link from 'next/link';
import { LazyMotion, domMax, m, useReducedMotion } from 'motion/react';
import { useId, useState } from 'react';
import { Avatar } from '@/components/ui';
import { chainLabel, initials, txUrl, usd } from '@/lib/format';
import type { LargeTransfer } from '@/lib/transfers';
import { TRANSFER_SIZES, TRANSFERS_PER_TAB } from '@/lib/transfer-sizes';

/** Every row has the same height, and an empty tab keeps the table's height, so tabs never move the page. */
const ROW_H = 64;
const HEAD_H = 45;
export const TABLE_H = HEAD_H + ROW_H * TRANSFERS_PER_TAB;

const TH = 'px-3 py-3 font-normal whitespace-nowrap';
const PAD_L = 'pl-4 sm:pl-5 lg:pl-7';
const PAD_R = 'pr-4 sm:pr-5 lg:pr-7';

const stamp = (iso: string) =>
  new Date(iso).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'UTC',
  });

function ExternalIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M6.5 3.5H4A1.5 1.5 0 0 0 2.5 5v7A1.5 1.5 0 0 0 4 13.5h7a1.5 1.5 0 0 0 1.5-1.5V9.5M9.5 2.5h4v4M13.5 2.5 7.5 8.5" />
    </svg>
  );
}

function KindLabel({ kind }: { kind: LargeTransfer['kind'] }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        aria-hidden
        className={`size-1.5 shrink-0 rounded-full ${kind === 'mint' ? 'bg-accent' : 'bg-s3'}`}
      />
      {kind === 'mint' ? 'Minted' : 'Redeemed'}
    </span>
  );
}

export function LargeTransfersTable({ rows, days }: { rows: LargeTransfer[]; days: number }) {
  // Opens on the largest size that has rows, so the biggest movements are what a visitor sees first.
  const [active, setActive] = useState<string>(
    () =>
      TRANSFER_SIZES.findLast((s) => rows.some((r) => r.usd >= s.min && r.usd < s.max))?.key ??
      TRANSFER_SIZES[0].key,
  );
  const uid = useId();
  const reduced = useReducedMotion();
  const size = TRANSFER_SIZES.find((s) => s.key === active) ?? TRANSFER_SIZES[0];
  const shown = rows
    .filter((r) => r.usd >= size.min && r.usd < size.max)
    .slice(0, TRANSFERS_PER_TAB);

  return (
    <LazyMotion features={domMax}>
      <div
        role="tablist"
        aria-label="Size of mint or redemption"
        className={`flex gap-3 border-b border-rule sm:gap-6 ${PAD_L} ${PAD_R}`}
      >
        {TRANSFER_SIZES.map((s) => (
          <button
            key={s.key}
            type="button"
            role="tab"
            aria-selected={s.key === active}
            onClick={() => setActive(s.key)}
            className={`relative -mb-px h-12 shrink-0 border-b-2 border-transparent text-[13px] font-medium tracking-[-0.01em] whitespace-nowrap transition-colors duration-150 sm:text-[16px] ${
              s.key === active ? 'text-ink' : 'text-faint hover:text-muted'
            }`}
          >
            {s.label}
            {s.key === active ? (
              <m.span
                layoutId={`lt-tab-${uid}`}
                aria-hidden
                className="absolute inset-x-0 -bottom-0.5 h-0.5 bg-accent"
                transition={reduced ? { duration: 0 } : { duration: 0.2, ease: [0.65, 0, 0.35, 1] }}
              />
            ) : null}
          </button>
        ))}
      </div>
      {/* No sideways scroll: network goes first, then date, then the kind (all fold into the name cell or under the amount). */}
      <div className="@container" style={{ minHeight: TABLE_H }}>
        {shown.length === 0 ? (
          <p
            className={`flex items-center text-[14px] text-muted ${PAD_L} ${PAD_R}`}
            style={{ height: TABLE_H }}
          >
            No mints or redemptions of {size.label} in the last {days} days.
          </p>
        ) : (
          <table className="w-full text-[14px]">
            <thead>
              <tr className="bg-wash text-left text-[13px] text-muted" style={{ height: HEAD_H }}>
                <th
                  scope="col"
                  className={`${TH} hidden w-12 pl-4 sm:pl-5 lg:pl-7 @min-[480px]:table-cell`}
                >
                  #
                </th>
                <th
                  scope="col"
                  className={`${TH} pr-2 pl-4 sm:pl-5 @min-[480px]:pl-2 @min-[480px]:sm:pl-2`}
                >
                  Product
                </th>
                <th scope="col" className={`${TH} hidden @min-[560px]:table-cell`}>
                  Type
                </th>
                <th scope="col" className={`${TH} text-right ${PAD_R}`}>
                  Amount
                </th>
                <th scope="col" className={`${TH} hidden @min-[680px]:table-cell`}>
                  Date (UTC)
                </th>
                <th scope="col" className={`${TH} hidden @min-[820px]:table-cell`}>
                  Network
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r, i) => {
                const href = txUrl(r.chainId, r.txHash);
                return (
                  <tr
                    key={`${r.chainId}:${r.txHash}:${i}`}
                    className="border-t border-rule hover:bg-wash"
                    style={{ height: ROW_H }}
                  >
                    <td
                      className={`hidden w-12 font-mono text-[12px] text-faint @min-[480px]:table-cell ${PAD_L}`}
                    >
                      {i + 1}
                    </td>
                    <td className="py-1 pr-2 pl-4 sm:pl-5 @min-[480px]:pl-2 @min-[480px]:sm:pl-2">
                      <Link
                        href={`/vaults/${r.slug}`}
                        className="flex min-h-11 min-w-0 items-center gap-3"
                      >
                        <Avatar text={initials(r.name)} src={r.logo} tone="soft" size={28} />
                        <span className="min-w-0">
                          <span className="block font-medium wrap-anywhere text-ink">{r.name}</span>
                          <span className="block text-[12px] text-muted @min-[680px]:hidden">
                            {chainLabel(r.chainId)} · {stamp(r.at)}
                          </span>
                          <span className="hidden text-[12px] text-muted @min-[680px]:block @min-[820px]:hidden">
                            {chainLabel(r.chainId)}
                          </span>
                        </span>
                      </Link>
                    </td>
                    <td className="hidden px-3 whitespace-nowrap text-ink @min-[560px]:table-cell">
                      <KindLabel kind={r.kind} />
                    </td>
                    <td className={`px-3 text-right ${PAD_R}`}>
                      <span className="inline-flex items-center justify-end gap-1.5 font-mono whitespace-nowrap text-ink tabular-nums">
                        {usd(r.usd)}
                        {href ? (
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Open the ${r.kind === 'mint' ? 'mint' : 'redemption'} transaction on the block explorer`}
                            className="-m-2.5 inline-flex size-11 items-center justify-center text-faint hover:text-ink"
                          >
                            <ExternalIcon />
                          </a>
                        ) : null}
                      </span>
                      <span className="block text-[12px] text-muted @min-[560px]:hidden">
                        <KindLabel kind={r.kind} />
                      </span>
                    </td>
                    <td className="hidden px-3 whitespace-nowrap tabular-nums @min-[680px]:table-cell">
                      {stamp(r.at)}
                    </td>
                    <td className="hidden px-3 whitespace-nowrap @min-[820px]:table-cell">
                      {chainLabel(r.chainId)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </LazyMotion>
  );
}
