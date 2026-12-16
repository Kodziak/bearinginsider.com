import { OG_SIZE, OG_TYPE } from '@/lib/og';
import { providersOg } from '@/lib/og-pages';

export const alt =
  'Providers and what they publish: provider count, products listed and tracked TVL, with source and date';
export const size = OG_SIZE;
export const contentType = OG_TYPE;
export const revalidate = 3600;

export default function Image() {
  return providersOg();
}
