import { COMPANY } from '@/lib/site';
import { OG_SIZE, OG_TYPE, ogCard } from '@/lib/og';

export const alt = 'BearingInsider: Terms of service';
export const size = OG_SIZE;
export const contentType = OG_TYPE;

export default function Image() {
  return ogCard({
    title: 'Terms of service',
    subtitle: `BearingInsider is operated by ${COMPANY.name}, ${COMPANY.country}.`,
  });
}
