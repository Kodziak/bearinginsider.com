import { OG_SIZE, OG_TYPE } from '@/lib/og';
import { stockOg } from '@/lib/og-equities';

export const alt =
  'A stock or fund as tokens from xStocks, Robinhood, Coinbase, Ondo and Backpack Securities, side by side with source and date';
export const size = OG_SIZE;
export const contentType = OG_TYPE;
export const revalidate = 3600;

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  return stockOg((await params).slug);
}
