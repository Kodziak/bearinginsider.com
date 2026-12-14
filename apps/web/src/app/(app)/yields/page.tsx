import { permanentRedirect } from 'next/navigation';

/**
 * The yield sources page is now the "Yield breakdown" view of Vaults. Old links, with their
 * filters, land on it: /yields?chain=1 becomes /vaults?view=yield&chain=1. A route-level redirect
 * (308) works the same under `next dev`, `next start` and OpenNext on Cloudflare.
 */
export default async function YieldsRedirect({ searchParams }: PageProps<'/yields'>) {
  const params = new URLSearchParams({ view: 'yield' });
  for (const [k, v] of Object.entries(await searchParams)) {
    if (k === 'view') continue;
    for (const x of Array.isArray(v) ? v : v === undefined ? [] : [v]) params.append(k, x);
  }
  permanentRedirect(`/vaults?${params.toString()}`);
}
