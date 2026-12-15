import { OG_SIZE, OG_TYPE } from '@/lib/og';
import { vaultsOg } from '@/lib/og-pages';

export const alt =
  'Vaults: products listed, tracked TVL and median 30-day APY, with source and date';
export const size = OG_SIZE;
export const contentType = OG_TYPE;
export const revalidate = 3600;

export default function Image() {
  return vaultsOg();
}
