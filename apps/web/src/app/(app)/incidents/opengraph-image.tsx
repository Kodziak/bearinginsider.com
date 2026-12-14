import { OG_SIZE, OG_TYPE } from '@/lib/og';
import { incidentsOg } from '@/lib/og-pages';

export const alt =
  'Incidents: documented and detected incidents for tracked products and the latest documented date, with source and date';
export const size = OG_SIZE;
export const contentType = OG_TYPE;
export const revalidate = 3600;

export default function Image() {
  return incidentsOg();
}
