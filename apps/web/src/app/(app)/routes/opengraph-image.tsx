import { OG_SIZE, OG_TYPE } from '@/lib/og';
import { routesOg } from '@/lib/og-pages';

export const alt =
  'Routes by asset: the tracked vaults, lending markets and loops that take a token you hold';
export const size = OG_SIZE;
export const contentType = OG_TYPE;
export const revalidate = 3600;

export default function Image() {
  return routesOg();
}
