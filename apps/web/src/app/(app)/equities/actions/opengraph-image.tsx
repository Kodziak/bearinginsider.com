import { OG_SIZE, OG_TYPE } from '@/lib/og';
import { plainOg } from '@/lib/og-pages';

export const alt =
  'Corporate actions on xStocks tokens: dividends, splits and spin-offs, from Backed';
export const size = OG_SIZE;
export const contentType = OG_TYPE;
export const revalidate = 3600;

export default function Image() {
  return plainOg(
    'Corporate actions',
    'Dividends, splits and other events on xStocks tokens, from Backed',
  );
}
