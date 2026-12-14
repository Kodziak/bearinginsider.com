import type { Metadata, Viewport } from 'next';
import { IBM_Plex_Mono, Instrument_Serif, Inter_Tight } from 'next/font/google';
import { CookieConsent } from '@/components/analytics/cookie-consent';
import { GoogleTag } from '@/components/analytics/google-tag';
import { MotionGate } from '@/components/motion-gate';
import { JsonLd, SITE_JSON_LD } from '@/lib/seo';
import { SITE_DESCRIPTION, SITE_NAME, SITE_TAGLINE, SITE_URL } from '@/lib/site';
import './globals.css';

const sans = Inter_Tight({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-inter-tight',
  // Preloaded via the Link header; on a slow link the metric-matched fallback stays for this page
  // instead of swapping late and reflowing text (layout shift). The next page has it cached.
  display: 'optional',
});
const serif = Instrument_Serif({
  subsets: ['latin'],
  weight: '400',
  style: 'italic',
  variable: '--font-instrument-serif',
});
const mono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-plex-mono',
  display: 'optional',
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${SITE_NAME}: ${SITE_TAGLINE}`, template: `%s · ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  formatDetection: { telephone: false },
  // Canonical and og:url are set per page: a canonical here would be inherited by every page.
  openGraph: { type: 'website', siteName: SITE_NAME, locale: 'en_US' },
  twitter: { card: 'summary_large_image' },
};

export const viewport: Viewport = {
  themeColor: '#141517',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className={`${sans.variable} ${serif.variable} ${mono.variable}`}
    >
      <head>
        <GoogleTag />
      </head>
      <body className="font-sans antialiased">
        <JsonLd data={SITE_JSON_LD} />
        {children}
        <MotionGate />
        <CookieConsent />
      </body>
    </html>
  );
}
