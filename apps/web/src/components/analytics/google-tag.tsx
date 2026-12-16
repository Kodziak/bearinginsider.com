import { CONSENT_STORAGE_KEY, GA_ID } from '@/lib/analytics';

/**
 * Google Analytics 4, consent mode v2 in its basic form, for visitors in the EEA: gtag.js is not
 * loaded and nothing is sent to Google until the visitor presses "Accept". No cookieless pings, no
 * request to googletagmanager.com before consent.
 *
 * The inline script only queues the consent defaults and config in dataLayer (local, nothing leaves
 * the browser). It loads gtag.js when consent was granted on an earlier visit; otherwise it shows the
 * banner (cookie-consent.tsx, in the HTML of every page) and loads gtag.js after "Accept". Withdrawing
 * sets analytics_storage back to denied and deletes the _ga cookies. There are no ads: ad_storage, ad_user_data and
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
(function(){var k=${JSON.stringify(CONSENT_STORAGE_KEY)},h=document.documentElement,loaded;
function read(){try{return localStorage.getItem(k)}catch(e){return null}}
function write(v){try{v?localStorage.setItem(k,v):localStorage.removeItem(k)}catch(e){}}
function ask(on){on?h.setAttribute('data-consent','ask'):h.removeAttribute('data-consent')}
function grant(){gtag('consent','update',{analytics_storage:'granted'});if(loaded)return;loaded=true;var s=document.createElement('script');s.async=true;s.src='https://www.googletagmanager.com/gtag/js?id='+encodeURIComponent(${id});document.head.appendChild(s)}
function withdraw(){gtag('consent','update',{analytics_storage:'denied'});var d=location.hostname.replace(/^www\\./,'');document.cookie.split(';').forEach(function(c){var n=c.split('=')[0].trim();if(n.indexOf('_ga')===0){document.cookie=n+'=; Max-Age=0; path=/; domain=.'+d;document.cookie=n+'=; Max-Age=0; path=/'}})}
var v=read();if(v==='granted')grant();else if(v!=='denied')ask(true);
document.addEventListener('click',function(e){var t=e.target;if(!t||!t.closest)return;var b=t.closest('[data-consent-choice]');
if(b){var c=b.getAttribute('data-consent-choice');write(c);ask(false);if(c==='granted')grant();return}
if(t.closest('[data-consent-open]')){if(read()==='granted')withdraw();write(null);ask(true)}})})()`;
  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}
