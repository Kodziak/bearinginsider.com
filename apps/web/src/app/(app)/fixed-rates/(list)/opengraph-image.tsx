import { OG_SIZE, OG_TYPE } from '@/lib/og';
import { fixedRatesOg } from '@/lib/og-pages';

export const alt =
  'Fixed rates: Pendle principal tokens listed and the 3-month T-bill, with source and date';
export const size = OG_SIZE;
export const contentType = OG_TYPE;
export const revalidate = 3600;

export default function Image() {
  return fixedRatesOg();
}
