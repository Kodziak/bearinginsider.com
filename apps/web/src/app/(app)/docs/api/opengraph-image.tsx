import { OG_SIZE, OG_TYPE } from '@/lib/og';
import { notFound } from 'next/navigation';
import { plainOg } from '@/lib/og-pages';
import { API_PUBLIC } from '@/lib/site';

export const alt = 'API: free JSON data on tokenized yield, each value with its source and as-of';
export const size = OG_SIZE;
export const contentType = OG_TYPE;
export const revalidate = 3600;

export default function Image() {
  if (!API_PUBLIC) notFound();
  return plainOg('API', 'Free JSON data on tokenized yield, each value with its source and as-of');
}
