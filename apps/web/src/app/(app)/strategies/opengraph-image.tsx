import { OG_SIZE, OG_TYPE } from '@/lib/og';
import { plainOg } from '@/lib/og-pages';
import { PAGE_HEADS } from '@/lib/page-heads';

export const alt =
  'Strategies: plan where an asset goes, step by step, and see what the plan earns and owes';
export const size = OG_SIZE;
export const contentType = OG_TYPE;
export const revalidate = 3600;

export default function Image() {
  return plainOg(PAGE_HEADS.strategies.title, PAGE_HEADS.strategies.subtitle);
}
