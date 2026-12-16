import { OG_SIZE, OG_TYPE } from '@/lib/og';
import { notFound } from 'next/navigation';
import { SDK_DOCS_ON } from '@/lib/docs-flags';
import { plainOg } from '@/lib/og-pages';

export const alt = 'TypeScript SDK: a typed client for the BearingInsider API';
export const size = OG_SIZE;
export const contentType = OG_TYPE;
export const revalidate = 3600;

export default function Image() {
  if (!SDK_DOCS_ON) notFound();
  return plainOg('TypeScript SDK', 'A typed client for the API, with no runtime dependencies');
}
