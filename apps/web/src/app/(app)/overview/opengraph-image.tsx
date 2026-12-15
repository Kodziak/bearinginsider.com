import { OG_SIZE, OG_TYPE } from '@/lib/og';
import { overviewOg } from '@/lib/og-pages';

export const alt =
  'Overview of tokenized yield: tracked TVL, products listed, median 30-day APY and the 3-month T-bill, with source and date';
export const size = OG_SIZE;
export const contentType = OG_TYPE;
export const revalidate = 3600;

export default function Image() {
  return overviewOg();
}
