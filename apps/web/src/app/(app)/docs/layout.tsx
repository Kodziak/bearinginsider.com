import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { DocsTabs } from '@/components/docs/docs-tabs';
import { docsTabs } from '@/lib/docs-flags';
import { API_PUBLIC } from '@/lib/site';

/** Every docs page answers 404 while API_PUBLIC is off. The pages gate their own flags too. */
export default function DocsLayout({ children }: { children: ReactNode }) {
  if (!API_PUBLIC) notFound();
  return (
    <div className="mx-auto max-w-[1600px]">
      <DocsTabs tabs={docsTabs()} />
      {children}
    </div>
  );
}
