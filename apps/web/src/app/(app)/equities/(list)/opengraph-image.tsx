import { OG_SIZE, OG_TYPE } from '@/lib/og';
import { equitiesOg } from '@/lib/og-equities';

export const alt =
  'Tokenized equities: xStocks listed, issuer-reported TVL and chains, with source and date';
export const size = OG_SIZE;
export const contentType = OG_TYPE;
export const revalidate = 3600;

export default function Image() {
  return equitiesOg();
}
