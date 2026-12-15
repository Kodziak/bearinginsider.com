import { ExternalLink } from 'lucide-react';
import { date } from '@/lib/format';
import { explorerUrl } from './format';

/** "read on-chain at block N" with an explorer link to the contract the fact is about. */
export function FactSource({
  chainId,
  address,
  block,
  checkedAt,
  label = 'Read on-chain',
  showTime = false,
}: {
  chainId: number;
  address: string;
  block: number;
  checkedAt: string;
  label?: string;
  /** Print the read time next to the block, where a later event can supersede the read. */
  showTime?: boolean;
}) {
  const url = explorerUrl(chainId, address);
  return (
    <span
      className="text-[12px] text-faint tabular-nums"
      title={`Checked ${checkedAt.slice(0, 16).replace('T', ' ')} UTC`}
    >
      {label} at block {block.toLocaleString('en-US')}
      {showTime ? `, ${date(checkedAt)} ${checkedAt.slice(11, 16)} UTC` : ''}
      {url ? (
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          aria-label="Open in explorer"
          className="ml-1.5 inline-block align-[-2px] text-faint hover:text-ink"
        >
          <ExternalLink size={12} />
        </a>
      ) : null}
    </span>
  );
}

export function Unreadable() {
  return <span className="text-faint">Could not read</span>;
}

export function AddressLink({ chainId, address }: { chainId: number; address: string }) {
  const url = explorerUrl(chainId, address);
  const text = `${address.slice(0, 6)}…${address.slice(-4)}`;
  return url ? (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      title={address}
      className="font-mono text-[13px] text-accent hover:underline"
    >
      {text}
    </a>
  ) : (
    <span className="font-mono text-[13px]">{text}</span>
  );
}
