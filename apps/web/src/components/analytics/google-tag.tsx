import { CONSENT_STORAGE_KEY, GA_ID, LOAD_GA_FN } from '@/lib/analytics';

/**
 * Google Analytics 4, consent mode v2 in its basic form, for visitors in the EEA: gtag.js is not
 * loaded and nothing is sent to Google until the visitor presses "Accept". No cookieless pings, no
 * request to googletagmanager.com before consent.
 *
 * The inline script only queues the consent defaults and config in dataLayer (local, nothing leaves
 * the browser). It loads gtag.js when consent was granted on an earlier visit; otherwise the banner
 * calls window[LOAD_GA_FN]() after "Accept". There are no ads: ad_storage, ad_user_data and
 * ad_personalization stay denied for good, and consent only ever grants analytics_storage.
 *
 * Order matters (Google: consent defaults called out of order don't work): default, redaction, the
 * stored "granted" update, then `js` and `config`, all before gtag.js runs.
 *
 * Page views: GA4 enhanced measurement ("Page changes based on browser history events", on by
 * default) sends page_view on App Router navigations itself, so there is no manual page_view here.
 */
export function GoogleTag() {
  if (!GA_ID) return null;
  const id = JSON.stringify(GA_ID);
  const script = `window.dataLayer=window.dataLayer||[];
window.gtag=function(){window.dataLayer.push(arguments)};
gtag('consent','default',{ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'denied'});
gtag('set','ads_data_redaction',true);
gtag('js',new Date());
gtag('config',${id});
window.${LOAD_GA_FN}=function(){if(window.__bearingGaLoaded)return;window.__bearingGaLoaded=true;gtag('consent','update',{analytics_storage:'granted'});var s=document.createElement('script');s.async=true;s.src='https://www.googletagmanager.com/gtag/js?id='+encodeURIComponent(${id});document.head.appendChild(s)};
try{if(localStorage.getItem(${JSON.stringify(CONSENT_STORAGE_KEY)})==='granted'){window.${LOAD_GA_FN}()}}catch(e){}`;
  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}
