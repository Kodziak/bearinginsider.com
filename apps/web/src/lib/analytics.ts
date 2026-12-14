/**
 * GA4 measurement ID. Public by design (it is in every page's HTML), so production builds fall back
 * to the site's ID when NEXT_PUBLIC_GA_ID is not set; dev builds send nothing unless it is set.
 * With no ID there is no tag and no consent banner.
 */
export const GA_ID =
  process.env.NEXT_PUBLIC_GA_ID || (process.env.NODE_ENV === 'production' ? 'G-3XM84LF2YR' : '');

/** localStorage key holding the visitor's choice: 'granted' or 'denied'. */
export const CONSENT_STORAGE_KEY = 'bearinginsider:consent';

/** Global the inline tag defines; the banner calls it after "Accept" to load gtag.js. */
export const LOAD_GA_FN = '__bearingLoadGa';
