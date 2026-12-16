import { COMPARE_KEY, COMPARE_MAX } from '@/lib/page-heads';
import { STRATEGIES_KEY } from '@/lib/strategy/codec';
import { PLAN_GLOBAL, PLAN_LINK } from '@/lib/strategy/link';
import { WATCH_KEY, WATCH_MAX } from '@/lib/watchlist';

/**
 * The server does not know the lists a reader saved: they live in the browser. This runs in <head>,
 * before anything is drawn, so /watchlist and /compare open as the page they will be:
 * - an address without products goes straight to the saved ones, instead of showing the empty page
 *   first and then replacing it;
 * - a watchlist address with products not saved here marks <html data-watch="new">, which shows the
 *   save button (globals.css) from the first paint.
 * - a shared strategy (/strategies#plan=…) is taken out of the address and kept for the page, so no
 *   script that loads later, such as analytics, can read the plan from the address.
 * - /strategies with a plan to open, saved here or in the link, marks <html data-plan>, so the first
 *   paint is the board's placeholder and not the empty page. "link" also keeps room for the note
 *   that the plan came from a link.
 * Links inside the app carry the products themselves (useNavHref in nav-links.tsx).
 */
export function SavedListsBoot() {
  const script = `(function(){var p=location.pathname;
if(p==='/strategies'){var n=0;
if(location.hash.indexOf(${JSON.stringify(`#${PLAN_LINK}`)})===0){window[${JSON.stringify(PLAN_GLOBAL)}]=location.hash;history.replaceState(history.state,'',p);n='link'}
else try{var v=JSON.parse(localStorage.getItem(${JSON.stringify(STRATEGIES_KEY)})),s=v.list.filter(function(x){return x.id===v.open})[0]||v.list[0];
if(s){n='saved';document.documentElement.style.setProperty('--plan-boxes',+s.boxes.length||0)}}catch(e){}
if(n)document.documentElement.setAttribute('data-plan',n);return}
var w=p==='/watchlist';if(!w&&p!=='/compare')return;
var l=[],q=new URLSearchParams(location.search).get('slugs');
try{l=JSON.parse(localStorage.getItem(w?${JSON.stringify(WATCH_KEY)}:${JSON.stringify(COMPARE_KEY)}))}catch(e){}
l=(Array.isArray(l)?l:[]).filter(function(s){return typeof s==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/.test(s)}).slice(0,w?${WATCH_MAX}:${COMPARE_MAX});
if(q===null){if(l.length)location.replace(p+'?slugs='+l.map(encodeURIComponent).join(','))}
else if(w&&q.split(',').some(function(s){return s.trim()&&l.indexOf(s.trim())<0}))document.documentElement.setAttribute('data-watch','new')})()`;
  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}
