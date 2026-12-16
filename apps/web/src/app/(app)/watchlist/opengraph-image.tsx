import { OG_SIZE, OG_TYPE } from '@/lib/og';
import { plainOg } from '@/lib/og-pages';
import { PAGE_HEADS } from '@/lib/page-heads';

export const alt = 'Watchlist: products you saved and what changed on them, kept in your browser';
export const size = OG_SIZE;
export const contentType = OG_TYPE;
export const revalidate = 3600;

export default function Image() {
  return plainOg(PAGE_HEADS.watchlist.title, PAGE_HEADS.watchlist.subtitle);
}
