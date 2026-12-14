import { OG_SIZE, OG_TYPE } from '@/lib/og';
import { equityOg } from '@/lib/og-equities';

export const alt =
  'xStock: issuer-reported TVL, circulating supply and chains, with source and date';
export const size = OG_SIZE;
export const contentType = OG_TYPE;
export const revalidate = 3600;

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  return equityOg((await params).slug);
}
