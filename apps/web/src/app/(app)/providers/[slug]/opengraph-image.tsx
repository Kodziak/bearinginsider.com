import { OG_SIZE, OG_TYPE } from '@/lib/og';
import { providerOg } from '@/lib/og-pages';

export const alt =
  'A provider: role, tracked TVL or supply, products listed, median APY and chains, with source and date';
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return providerOg(slug);
}
