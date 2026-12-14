import type { AdminFacts, ContractFacts } from '@bearing/core';
import { EXPLORER } from '@/lib/format';

/** Seconds as the largest whole unit that reads naturally: 90 s, 12 min, 5 h, 3 days. */
export function span(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return '—';
  if (seconds < 60) return `${Math.round(seconds)} s`;
  if (seconds < 3_600) return `${Math.round(seconds / 60)} min`;
  if (seconds < 48 * 3_600) return `${Math.round(seconds / 3_600)} h`;
  const days = Math.round(seconds / 86_400);
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

/** Contract delay (timelock) in plain units. 0 means no delay. */
export function delay(seconds: number): string {
  if (seconds === 0) return 'no delay';
  if (seconds % 86_400 === 0) return `${seconds / 86_400} ${seconds === 86_400 ? 'day' : 'days'}`;
  if (seconds % 3_600 === 0) return `${seconds / 3_600} ${seconds === 3_600 ? 'hour' : 'hours'}`;
  return `${Math.round(seconds / 60)} min`;
}

export const explorerUrl = (chainId: number, address: string): string | null => {
  const base = EXPLORER[chainId];
  return base ? `${base}${address}` : null;
};

export const txUrl = (chainId: number | null, hash: string): string | null => {
  const base = chainId === null ? EXPLORER[1] : EXPLORER[chainId];
  return base ? `${base.replace(/\/(address|account)\/$/, '/tx/')}${hash}` : null;
};

/** A field is unknown when the check listed it (or a parent of it) as a failed read. */
export function isUnknown(f: Pick<ContractFacts, 'unknown'>, field: string): boolean {
  return (f.unknown ?? []).some((u) => u === field || u.startsWith(`${field}.`));
}

/** What an address is, as a plain statement. Never a verdict. */
export function adminLabel(f: AdminFacts): string {
  switch (f.type) {
    case 'safe':
      return f.safe ? `Safe multisig, ${f.safe.summary}` : 'Safe multisig';
    case 'timelock':
      return f.timelock
        ? `Timelock, ${delay(f.timelock.minDelaySeconds)} minimum delay`
        : 'Timelock';
    case 'eoa':
      return f.delegatedTo ? 'Single key (EOA), EIP-7702 delegated' : 'Single key (EOA)';
    case 'proxy-admin':
      return 'Proxy admin contract';
    default:
      return 'Contract';
  }
}

export const PROXY_LABEL: Record<string, string> = {
  none: 'Not a proxy',
  eip1967: 'Upgradeable proxy (EIP-1967)',
  'eip1967-beacon': 'Beacon proxy (EIP-1967)',
  eip1822: 'Upgradeable proxy (EIP-1822)',
  eip1167: 'Minimal clone (EIP-1167)',
  unknown: 'Could not read',
};

export const ORACLE_LABEL: Record<string, string> = {
  feeds: 'Price feeds',
  'fixed-price': 'Fixed price',
  'vault-rate': 'Vault exchange rate',
  unknown: 'Unknown type',
};
