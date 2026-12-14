import { midasListing } from '@bearing/registry';

/**
 * True when the issuer shows the product publicly. A Midas product that midas.app does not list
 * (white-label or retired) is not public: BearingInsider indexes it but does not show it anywhere.
 * Every other provider is filtered to what it lists when its snapshot is built.
 */
export const isPublicProduct = (slug: string) => midasListing(slug)?.listed !== false;

/**
 * Accountable rows its app shows: `visible` is not false. `opportunities_public` is false on nearly
 * every live product (46 of 47 on 2026-12-07, including the largest), so it does not mean "private"
 * and is not used. The snapshot's `private_items` are dropped where the snapshot is read.
 */
export const isPublicLoan = (l: { visible?: boolean | null }) => l.visible !== false;
