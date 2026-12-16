import { OG_SIZE, OG_TYPE } from '@/lib/og';
import { notFound } from 'next/navigation';
import { MCP_DOCS_ON } from '@/lib/docs-flags';
import { plainOg } from '@/lib/og-pages';

export const alt = 'MCP server: the same tokenized yield facts as the API, for AI assistants';
export const size = OG_SIZE;
export const contentType = OG_TYPE;
export const revalidate = 3600;

export default function Image() {
  if (!MCP_DOCS_ON) notFound();
  return plainOg('MCP server', 'The same facts as the API, for AI assistants');
}
