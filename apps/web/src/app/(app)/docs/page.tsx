import { notFound, redirect } from 'next/navigation';
import { API_PUBLIC } from '@/lib/site';

/** The docs index is the API page; the tabs above it lead to the SDK, MCP and changelog. */
export default function DocsIndex() {
  if (!API_PUBLIC) notFound();
  redirect('/docs/api');
}
