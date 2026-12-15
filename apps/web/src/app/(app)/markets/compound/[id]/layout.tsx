import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { getComet } from '@/lib/compound';

export default async function CometLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  // Checked here, above loading.tsx: notFound() inside the page's streamed boundary answers 200.
  if (!(await getComet(id))) notFound();
  return children;
}
