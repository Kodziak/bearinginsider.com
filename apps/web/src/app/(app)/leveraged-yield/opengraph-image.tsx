import { OG_SIZE, OG_TYPE } from '@/lib/og';
import { leveragedOg } from '@/lib/og-pages';

export const alt =
  'Leveraged yield: markets where a tracked product can be looped, by Morpho, Tydro and Euler, with source and date';
export const size = OG_SIZE;
export const contentType = OG_TYPE;
export const revalidate = 3600;

export default function Image() {
  return leveragedOg();
}
