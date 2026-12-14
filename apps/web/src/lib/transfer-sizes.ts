/** Size tabs of the "Largest mints and redemptions" block. Plain module: server and client both read it. */
export const TRANSFER_SIZES = [
  { key: 'xs', label: '$0–$100K', min: 0, max: 100_000 },
  { key: 's', label: '$100K–$1M', min: 100_000, max: 1_000_000 },
  { key: 'm', label: '$1M–$10M', min: 1_000_000, max: 10_000_000 },
  { key: 'l', label: '$10M+', min: 10_000_000, max: Infinity },
] as const;

export const TRANSFERS_PER_TAB = 10;
