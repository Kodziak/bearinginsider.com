import { OG_SIZE, OG_TYPE } from '@/lib/og';
import { marketsOg } from '@/lib/og-pages';

export const alt =
  'Lending markets: Morpho markets and Tydro reserves listed and the amount supplied, with source and date';
export const size = OG_SIZE;
export const contentType = OG_TYPE;
export const revalidate = 3600;

export default function Image() {
  return marketsOg();
}
