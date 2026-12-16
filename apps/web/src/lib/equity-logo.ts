import { EQUITY_LOGOS } from './equity-logos.generated';

// Apart from logos.ts: the list is long, and every page's header imports that file.
const EQUITIES = new Set(EQUITY_LOGOS);

/** Self-hosted xStock mark, keyed by the asset slug (lowercase symbol). `null` means initials. */
export const equityLogo = (slug: string) =>
  EQUITIES.has(slug) ? `/logos/equities/${slug}.webp` : null;
