import { OG_SIZE, OG_TYPE } from '@/lib/og';
import { reserveOg } from '@/lib/og-pages';

export const alt =
  'A lending reserve: supply APY, borrow APY, utilization and supplied amount, with source and date';
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  return reserveOg((await params).id);
}
