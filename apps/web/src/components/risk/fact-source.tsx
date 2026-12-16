import { explorerUrl } from './format';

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
