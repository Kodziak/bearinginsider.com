import { OG_SIZE, OG_TYPE } from '@/lib/og';
import { notFound } from 'next/navigation';
import { plainOg } from '@/lib/og-pages';
import { METHODOLOGY_PUBLIC } from '@/lib/site';

export const alt =
  'Methodology: how every number on BearingInsider is defined and where it comes from';
export const size = OG_SIZE;
export const contentType = OG_TYPE;
export const revalidate = 3600;

export default function Image() {
  if (!METHODOLOGY_PUBLIC) notFound();
  return plainOg(
    'Methodology',
    'How every number is defined, where it comes from and when we read it',
  );
}
