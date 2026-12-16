import type { Metadata } from 'next';
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL, X_HANDLE, X_URL } from './site';

/** Absolute URL for a site path. */
export const absolute = (path: string) => `${SITE_URL}${path === '/' ? '' : path}`;

/** Shorten to `max` characters on a word boundary, with an ellipsis. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ') > max * 0.6 ? cut.lastIndexOf(' ') : cut.length)}…`;
}

/** The first candidate that fits, else the last one shortened on a word boundary. */
export const fit = (candidates: string[], max: number) =>
  candidates.find((c) => c.length <= max) ?? clip(candidates.at(-1)!, max);

/**
 * Title, description, canonical, Open Graph and Twitter card for one page. The page's `openGraph`
 * replaces its parents' whole, images included, and an `images` list here would win over the
 * page's own card, so every page that uses this needs an opengraph-image file in its own folder
 * (share-images.test.ts checks it).
 */
export function pageMetadata(opts: {
  title: string;
  description: string;
  path: string;
  /** Skip the " · BearingInsider" suffix (home). */
  absoluteTitle?: boolean;
}): Metadata {
  const { title, description, path } = opts;
  const full = opts.absoluteTitle ? title : `${title} · ${SITE_NAME}`;
  return {
    title: opts.absoluteTitle ? { absolute: title } : title,
    description,
    alternates: { canonical: absolute(path) },
    openGraph: {
      type: 'website',
      siteName: SITE_NAME,
      locale: 'en_US',
      title: full,
      description,
      url: absolute(path),
    },
    twitter: { card: 'summary_large_image', site: `@${X_HANDLE}`, title: full, description },
  };
}

/** BreadcrumbList with absolute URLs. Items run from the root down; the last is the current page. */
export function breadcrumbJsonLd(items: { name: string; path: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: it.name,
      item: absolute(it.path),
    })),
  };
}

/** CollectionPage for a list page: what it is about, and where it sits. No ratings, no reviews. */
export function collectionPageJsonLd(opts: {
  name: string;
  description: string;
  path: string;
  about: string;
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: opts.name,
    description: opts.description,
    url: absolute(opts.path),
    about: opts.about,
    isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: SITE_URL },
  };
}

/** Dataset for a detail page whose figures we record. Facts about the data only: no ratings. */
export function datasetJsonLd(opts: {
  name: string;
  description: string;
  path: string;
  keywords: string[];
  variableMeasured: string[];
  dateModified?: string | null;
  isBasedOn?: string;
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    name: opts.name,
    description: opts.description,
    url: absolute(opts.path),
    creator: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
    ...(opts.isBasedOn ? { isBasedOn: opts.isBasedOn } : {}),
    keywords: opts.keywords,
    isAccessibleForFree: true,
    ...(opts.dateModified ? { dateModified: opts.dateModified } : {}),
    variableMeasured: opts.variableMeasured,
  };
}

export const SITE_JSON_LD = [
  {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_NAME,
    url: SITE_URL,
    description: SITE_DESCRIPTION,
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: `${SITE_URL}/vaults?q={search_term_string}` },
      'query-input': 'required name=search_term_string',
    },
  },
  {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: SITE_NAME,
    url: SITE_URL,
    logo: {
      '@type': 'ImageObject',
      url: `${SITE_URL}/icon-512.png`,
      width: 512,
      height: 512,
    },
    description: SITE_DESCRIPTION,
    sameAs: [X_URL],
  },
];

/** Inline JSON-LD. `<` is escaped so data can never close the script tag. */
export function JsonLd({ data }: { data: object | object[] }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }}
    />
  );
}
