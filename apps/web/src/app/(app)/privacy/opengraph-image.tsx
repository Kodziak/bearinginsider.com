import { COMPANY } from '@/lib/site';
import { OG_SIZE, OG_TYPE, ogCard } from '@/lib/og';

export const alt = 'BearingInsider: Privacy policy';
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default function Image() {
  return ogCard({
    title: 'Privacy policy',
    subtitle: `BearingInsider is operated by ${COMPANY.name}, ${COMPANY.country}.`,
  });
}
