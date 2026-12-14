import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { PROVIDERS, isProvider } from '@/lib/providers';
import { JsonLd, breadcrumbJsonLd } from '@/lib/seo';

export default async function ProviderLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!isProvider(slug)) notFound();
  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: 'Home', path: '/' },
          { name: 'Providers', path: '/providers' },
          { name: PROVIDERS[slug].name, path: `/providers/${slug}` },
        ])}
      />
      {children}
    </>
  );
}
