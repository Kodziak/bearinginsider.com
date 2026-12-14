import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { EXPLORER, shortAddress } from '@/lib/format';

const isEvm = (a: string) => /^0x[0-9a-fA-F]{40}$/.test(a);

/**
 * An address: the text links to our own address page (EVM only), and a small icon links to the
 * chain's explorer. Solana and other non-EVM accounts keep the explorer link alone.
 */
export function AddressRef({
  chainId,
  address,
  full = false,
  className = 'font-mono text-[13px]',
}: {
  chainId: number;
  address: string;
  /** Print the whole address instead of the short form. */
  full?: boolean;
  className?: string;
}) {
  const text = full ? address : shortAddress(address);
  const base = EXPLORER[chainId];
  const explorer = base ? (
    <a
      href={`${base}${address}`}
      target="_blank"
      rel="noreferrer"
      aria-label="Open in explorer"
      className="inline-flex size-5 shrink-0 items-center justify-center text-faint hover:text-ink max-lg:-my-3 max-lg:size-11"
    >
      <ExternalLink size={13} />
    </a>
  ) : null;
  if (!isEvm(address))
    return (
      <span className="inline-flex items-center gap-0.5">
        {base ? (
          <a
            href={`${base}${address}`}
            target="_blank"
            rel="noreferrer"
            title={address}
            className={`${className} text-accent hover:underline`}
          >
            {text}
          </a>
        ) : (
          <span className={className}>{text}</span>
        )}
      </span>
    );
  return (
    <span className="inline-flex items-center gap-0.5">
      <Link
        href={`/address/${address.toLowerCase()}`}
        title={address}
        className={`${className} wrap-anywhere text-accent hover:underline`}
      >
        {text}
      </Link>
      {explorer}
    </span>
  );
}
