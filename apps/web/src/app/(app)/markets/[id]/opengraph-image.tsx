import { OG_SIZE, OG_TYPE } from '@/lib/og';
import { morphoMarketOg } from '@/lib/og-pages';

export const alt =
  'A Morpho market: supply APY, borrow APY, utilization and supplied amount, with source and date';
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return morphoMarketOg(id);
}
