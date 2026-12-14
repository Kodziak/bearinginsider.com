import { OG_SIZE, OG_TYPE } from '@/lib/og';
import { changesOg } from '@/lib/og-pages';

export const alt =
  'Changes: new products in 30 days and the largest 30-day TVL move, with source and date';
export const size = OG_SIZE;
export const contentType = OG_TYPE;
export const revalidate = 3600;

export default function Image() {
  return changesOg();
}
