import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { getCurvanceRow } from '@/lib/curvance';

export default async function CurvanceLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  // Checked here, above loading.tsx: notFound() inside the page's streamed boundary answers 200.
  if (!(await getCurvanceRow(id))) notFound();
  return children;
}
