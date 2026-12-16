#!/usr/bin/env node
/**
 * Whole-site audit: crawls a sample of every route pattern and checks the classes of
 * problems found in the platform review so they can't silently return.
 *
 *   bun run --cwd apps/web audit:site                      # dev server on :3000
 *   BASE=https://bearinginsider.com bun run --cwd apps/web audit:site
 *   node scripts/site-audit.mjs --json                     # machine-readable report
 *   node scripts/site-audit.mjs --n=2 --verbose            # smaller sample, print every failure
 *
 * Options: --json, --verbose (no per-group cap), --n=<per pattern, default 4>, --cap=<links, default 300>.
 * Exit code is 1 when any check fails. No dependencies: Node 20+ (fetch).
 */

// ---------------------------------------------------------------- config
const CONFIG = {
  base: (process.env.BASE || 'http://localhost:3000').replace(/\/$/, ''),
  // Prod answers 403 to default user agents.
  userAgent:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  concurrency: 4,
  timeoutMs: 60_000,
  samplePerPattern: 4, // sitemap URLs per route pattern (vaults: per provider prefix)
  linkCap: 300, // distinct internal links resolved in the link check
  linkSamplePerPattern: 12, // max links per pattern in that check before the cap, so one pattern can't eat it
  searchIndexSample: 40,
  consistencySample: 5,

  fixedRoutes: [
    '/',
    '/overview',
    '/vaults',
    '/markets',
    '/leveraged-yield',
    '/fixed-rates',
    '/equities',
    '/equities/actions',
    '/compare',
    '/strategies',
    '/changes',
    '/incidents',
    '/providers',
    '/docs/api',
    '/methodology',
  ],

  // Route patterns, first match wins. Order matters (fixed routes are matched before these).
  patterns: [
    { name: 'vault', rx: /^\/vaults\/[^/]+$/ },
    { name: 'aave-market', rx: /^\/markets\/aave\/[^/]+$/ },
    { name: 'market', rx: /^\/markets\/[^/]+$/ },
    { name: 'provider', rx: /^\/providers\/[^/]+$/ },
    { name: 'stock', rx: /^\/equities\/stock\/[^/]+$/ },
    { name: 'equity', rx: /^\/equities\/[^/]+$/ },
    { name: 'fixed-rate', rx: /^\/fixed-rates\/[^/]+$/ },
    { name: 'address', rx: /^\/address\/[^/]+$/ },
  ],

  // Unknown slugs must answer exactly 404.
  notFoundProbes: [
    '/vaults/does-not-exist',
    '/equities/stock/does-not-exist',
    '/markets/does-not-exist',
    '/markets/aave/does-not-exist',
    '/providers/does-not-exist',
    '/equities/does-not-exist',
    '/fixed-rates/does-not-exist',
  ],

  // Text checks run on the page's own content (main + streamed segments), not the sidebar, topbar or footer.
  // Signed zero in either minus (ASCII or U+2212), any precision, percent or pp.
  forbiddenText:
    /[-−]0(?:\.0+)?(?:%| pp\b)|\bNaN\b|\bundefined\b|\[object Object\]|Infinity|null%/g,
  rawApiPath: /\/v0\/|\/v1\/blue/g,
  rawApiPathExempt: ['/docs/api'], // the API docs show paths on purpose
  // Read times and source state live in the data-status widget only (sidebar excluded from the text).
  statusText:
    /\bas of [^.]{0,40}\d\d:\d\d UTC\b|\bread \d{4}-\d\d-\d\d \d\d:\d\d|\bread at block\b|\bnot refreshed since\b|\bless than an hour ago\b|\boldest input\b/i,
  statusTextExempt: ['/methodology', '/docs'], // prefixes: pages that explain sources on purpose
  // Definitions and sources of figures live on /methodology; a page links there in one line.
  definitionsBlock:
    /\bSources and definitions\b|\bFormula, sources and limits\b|\bHow to read the yield breakdown\b|\bSources and coverage\b/,
  placeholderMax: { Soon: 0, 'Not read yet': 3 },

  // Tailwind classes banned by the design rules (variants like sm: are stripped before matching).
  bannedClass: /^(uppercase|tracking-(wide|wider|widest))$/,
  bannedTrackingMinEm: 0.05, // tracking-[0.1em] and up

  // Search snippet: whole <title> (with " · BearingInsider") and meta description lengths that
  // Google shows without cutting, one h1, and a canonical that names the page itself.
  meta: { titleMax: 78, descriptionMin: 70, descriptionMax: 160 },

  // Every detail pattern must link to at least one of these other patterns.
  deadEnd: {
    vault: ['market', 'aave-market', 'provider', 'address'],
    market: ['vault', 'address'],
    'aave-market': ['vault', 'address'],
    equity: ['stock', 'address'],
    stock: ['equity'],
    provider: ['vault'],
    'fixed-rate': ['address'],
  },
  // Every pattern/route here needs an inbound link from another crawled page. scope: content = main only.
  orphans: [
    { target: 'vault', scope: 'content' },
    { target: 'market', scope: 'content' },
    { target: 'aave-market', scope: 'content' },
    { target: 'provider', scope: 'content' },
    { target: 'equity', scope: 'content' },
    { target: 'stock', scope: 'content' },
    { target: 'fixed-rate', scope: 'content' },
    { target: 'address', scope: 'content' },
    { target: '/equities/actions', scope: 'content' },
    { target: '/compare', scope: 'content' },
    { target: '/incidents', scope: 'content' },
    { target: '/changes', scope: 'content' },
  ],

  searchIndexPath: '/search-index',
  searchIndexKinds: ['page', 'vault', 'provider', 'stock'],
  searchIndexLandingLabel: /^(home|landing|bearing(insider)?|bearing insider)$/i,

  // Consistency: money token in a /vaults row vs the first money token after the detail page h1,
  // and the product count in the overview subtitle vs the /vaults listed count.
  money: /\$\d[\d,]*(?:\.\d+)?\s?[KMBT]?\b/,
  listedCount: /(\d[\d,]*)\s+of\s+[\d,]+\s+tracked products/i, // on /vaults: '332 of 411 tracked products shown'
  overviewCount: /(\d[\d,]*)\s+(?:products|vaults)\b/i, // first match in overview content
};

// A typo in CONFIG must fail loudly: matchAll(undefined) matches the empty string everywhere.
for (const k of ['forbiddenText', 'rawApiPath', 'listedCount', 'overviewCount']) {
  if (!(CONFIG[k] instanceof RegExp)) throw new Error(`site-audit: CONFIG.${k} must be a RegExp`);
}

// ---------------------------------------------------------------- args
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(`--${n}`);
const opt = (n, d) => {
  const a = argv.find((x) => x.startsWith(`--${n}=`));
  return a ? Number(a.split('=')[1]) : d;
};
const JSON_OUT = flag('json');
const VERBOSE = flag('verbose');
const N = opt('n', Number(process.env.N) || CONFIG.samplePerPattern);
const LINK_CAP = opt('cap', CONFIG.linkCap);
const BASE = CONFIG.base;
const log = (...a) => {
  if (!JSON_OUT) console.error(...a);
};

// ---------------------------------------------------------------- http
async function http(path, { retries = 1 } = {}) {
  const url = path.startsWith('http') ? path : BASE + path;
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': CONFIG.userAgent, accept: 'text/html,application/json,*/*' },
        redirect: 'follow',
        signal: AbortSignal.timeout(CONFIG.timeoutMs),
      });
      const ct = res.headers.get('content-type') || '';
      const body = /text|json|xml/.test(ct) ? await res.text() : (await res.body?.cancel(), '');
      return { status: res.status, body, ct };
    } catch (e) {
      if (i >= retries) return { status: 0, body: '', ct: '', error: String(e?.message || e) };
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

async function pool(items, fn, n = CONFIG.concurrency) {
  const out = Array.from({ length: items.length });
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k], k);
      }
    }),
  );
  return out;
}

// ---------------------------------------------------------------- html helpers
const ENT = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#x27;': "'",
  '&#39;': "'",
  '&nbsp;': ' ',
  '&middot;': '·',
};
const decode = (s) =>
  s
    .replace(/&(?:amp|lt|gt|quot|nbsp|middot|#x27|#39);/g, (m) => ENT[m])
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d));
const stripNoise = (h) =>
  h
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|svg|template|noscript)\b[\s\S]*?<\/\1>/gi, '');
const toText = (h) =>
  decode(h.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();

/** Slice of `html` from the opening tag at `start` to its matching close (nested same-name tags counted). */
function balanced(html, start, tag) {
  const rx = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
  rx.lastIndex = start;
  let depth = 0,
    m;
  while ((m = rx.exec(html))) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(start, rx.lastIndex);
  }
  return html.slice(start);
}

/**
 * The page's own content: <main> plus the streamed Suspense segments (<div hidden id="S:n">) that React
 * appends after </main>. Excludes the sidebar (status widget), topbar, footer and menu sheets.
 * Pages without <main> fall back to the body minus aside/header/footer/nav/dialog.
 */
function contentHtml(raw) {
  const html = raw
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|svg|noscript)\b[\s\S]*?<\/\1>/gi, '');
  const parts = [];
  const mi = html.search(/<main\b/i);
  if (mi >= 0) {
    parts.push(balanced(html, mi, 'main'));
    for (const m of html.matchAll(/<div hidden(?:="")? id="S:[^"]*"[^>]*>/g)) {
      const seg = balanced(html, m.index, 'div');
      // Layout segments: the sidebar and menu sheet (<nav aria-label="Main">), the data-status widget
      // and dialogs. Match them by name: a page header with a breadcrumb <nav> can stream as a small
      // segment of its own (seen on prod 2026-12-08) and must stay.
      // Only small segments: a large one is page content that happens to stream with the widget.
      // A segment with a dialog is layout only when little text sits outside its dialogs: page
      // content can carry its own dialogs (MethodNote's "See more").
      const outside = toText(seg.replace(/<dialog\b[\s\S]*?<\/dialog>/gi, '')).length;
      if (
        toText(seg).length < 2500 &&
        (/Last update of each source|<nav\b[^>]*aria-label="Main"/i.test(seg) ||
          (/<dialog\b/i.test(seg) && outside < 300))
      )
        continue;
      parts.push(seg);
    }
    return parts.join('\n').replace(/<(aside|footer|dialog)\b[\s\S]*?<\/\1>/gi, '');
  }
  let body = html.replace(/<template\b[\s\S]*?<\/template>/gi, '');
  for (const t of ['aside', 'header', 'footer', 'nav', 'dialog'])
    body = body.replace(new RegExp(`<${t}\\b[\\s\\S]*?</${t}>`, 'gi'), '');
  return body;
}

function hrefs(html) {
  const out = new Set();
  for (const m of html.matchAll(/<a\b[^>]*?\shref="([^"]+)"/gi)) {
    let h = decode(m[1]).trim();
    if (h.startsWith(BASE)) h = h.slice(BASE.length) || '/';
    else if (/^https?:\/\/(www\.)?bearinginsider\.com/i.test(h))
      h = h.replace(/^https?:\/\/(www\.)?bearinginsider\.com/i, '') || '/';
    if (!h.startsWith('/') || h.startsWith('//')) continue;
    h = h.split('#')[0];
    const p = h.split('?')[0];
    if (!p || p.startsWith('/_next') || p.startsWith('/cdn-cgi')) continue;
    if (/\.(png|jpe?g|webp|avif|svg|ico|css|js|woff2?|ttf|gif|mp4)$/i.test(p)) continue;
    try {
      out.add(decodeURI(h));
    } catch {
      out.add(h);
    }
  }
  return [...out];
}

const pathOf = (u) => u.split('?')[0].replace(/(.)\/$/, '$1');
function classify(path) {
  const p = pathOf(path);
  if (CONFIG.fixedRoutes.includes(p)) return p;
  for (const { name, rx } of CONFIG.patterns) if (rx.test(p)) return name;
  return 'other';
}
const isDetail = (kind) => CONFIG.patterns.some((p) => p.name === kind);

// ---------------------------------------------------------------- failures
const failures = []; // { check, page, msg }
const fail = (check, page, msg) => failures.push({ check, page, msg });
const CHECKS = [
  'status',
  'not-found',
  'forbidden-text',
  'raw-api-path',
  'status-text',
  'definitions-block',
  'placeholders',
  'uppercase-labels',
  'search-meta',
  'links-resolve',
  'dead-end',
  'orphan',
  'search-index',
  'consistency-tvl',
  'consistency-count',
];

// ---------------------------------------------------------------- main
const pages = new Map(); // path -> { status, html, content, text, links, contentLinks, kind }

async function load(path) {
  if (pages.has(path)) return pages.get(path);
  const r = await http(path);
  const content = r.status === 200 ? contentHtml(r.body) : '';
  const page = {
    path,
    status: r.status,
    error: r.error,
    kind: classify(path),
    html: r.body,
    content,
    text: toText(content),
    links: r.status === 200 ? hrefs(stripNoise(r.body)) : [],
    contentLinks: r.status === 200 ? hrefs(content) : [],
  };
  pages.set(path, page);
  return page;
}

function spread(arr, n) {
  if (arr.length <= n) return arr;
  return Array.from({ length: n }, (_, i) => arr[Math.floor((i * arr.length) / n)]);
}

async function buildUrlSet() {
  const set = new Set(CONFIG.fixedRoutes);
  const sm = await http('/sitemap.xml');
  if (sm.status !== 200) {
    fail('status', '/sitemap.xml', `sitemap answered ${sm.status || sm.error}`);
    return [...set];
  }
  const paths = [...sm.body.matchAll(/<loc>([^<]+)<\/loc>/g)]
    .map((m) => {
      try {
        return decodeURI(new URL(decode(m[1])).pathname);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
  const groups = new Map();
  for (const p of paths) {
    const kind = classify(p);
    if (!isDetail(kind)) continue;
    // vaults: sample per provider prefix (morpho-1-0x… -> morpho)
    const key = kind === 'vault' ? `vault:${p.split('/')[2].split('-')[0]}` : kind;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  for (const list of groups.values()) for (const p of spread(list, N)) set.add(p);
  return [...set];
}

function checkPage(p) {
  const { path, text, html } = p;
  if (p.status !== 200) {
    fail('status', path, `status ${p.status || 'no response'}${p.error ? ` (${p.error})` : ''}`);
    return;
  }
  const bad = [...new Set([...text.matchAll(CONFIG.forbiddenText)].map((m) => m[0]))];
  for (const b of bad) {
    const i = text.indexOf(b);
    fail('forbidden-text', path, `"${b}" in "…${text.slice(Math.max(0, i - 30), i + 30)}…"`);
  }
  if (!CONFIG.rawApiPathExempt.includes(path)) {
    const raw = [...new Set([...text.matchAll(CONFIG.rawApiPath)].map((m) => m[0]))];
    for (const b of raw) {
      const i = text.indexOf(b);
      fail(
        'raw-api-path',
        path,
        `"${b}" visible in "…${text.slice(Math.max(0, i - 30), i + 40)}…"`,
      );
    }
  }
  const status = CONFIG.statusText.exec(text);
  if (status && !CONFIG.statusTextExempt.some((p) => path.startsWith(p))) {
    const i = status.index;
    fail(
      'status-text',
      path,
      `read time or source state in the page: "…${text.slice(Math.max(0, i - 40), i + 50)}…"`,
    );
  }
  const defs = CONFIG.definitionsBlock.exec(text);
  if (defs && !CONFIG.statusTextExempt.some((p) => path.startsWith(p))) {
    fail('definitions-block', path, `"${defs[0]}" in the page: definitions go on /methodology`);
  }
  for (const [word, max] of Object.entries(CONFIG.placeholderMax)) {
    const n = (text.match(new RegExp(`\\b${word}\\b`, 'g')) || []).length;
    if (n > max) fail('placeholders', path, `"${word}" appears ${n}x (max ${max})`);
  }
  // uppercase / letter-spaced labels: scan class attributes of the whole document
  const hits = new Map();
  for (const m of stripNoise(html).matchAll(/\sclass="([^"]*)"/g)) {
    for (const tok of m[1].split(/\s+/)) {
      const base = tok.split(':').pop();
      let hit = CONFIG.bannedClass.test(base);
      const arb = base.match(/^tracking-\[(\d*\.?\d+)em\]$/);
      if (arb && Number(arb[1]) >= CONFIG.bannedTrackingMinEm) hit = true;
      if (hit) hits.set(tok, (hits.get(tok) || 0) + 1);
    }
  }
  if (hits.size) fail('uppercase-labels', path, [...hits].map(([t, n]) => `${t} x${n}`).join(', '));
  checkMeta(p);
}

const attr = (html, rx) => {
  const m = html.match(rx);
  return m ? decode(m[1]) : null;
};

function checkMeta({ path, html }) {
  // Browsers get metadata streamed into the body, crawlers in the head: read the whole document.
  const head = stripNoise(html);
  if (/<meta name="robots" content="[^"]*noindex/.test(head)) return;
  const { titleMax, descriptionMin, descriptionMax } = CONFIG.meta;
  const title = attr(head, /<title>([^<]*)<\/title>/);
  if (!title) fail('search-meta', path, 'no <title>');
  else if (title.length > titleMax)
    fail('search-meta', path, `title is ${title.length} characters (max ${titleMax}): "${title}"`);
  const d = attr(head, /<meta name="description" content="([^"]*)"/);
  if (!d) fail('search-meta', path, 'no meta description');
  else if (d.length < descriptionMin || d.length > descriptionMax)
    fail(
      'search-meta',
      path,
      `description is ${d.length} characters (${descriptionMin}-${descriptionMax}): "${d.slice(0, 80)}…"`,
    );
  const canonical = attr(head, /<link rel="canonical" href="([^"]*)"/);
  if (!canonical) fail('search-meta', path, 'no canonical');
  else {
    let own = null;
    try {
      own = decodeURI(new URL(canonical).pathname);
    } catch {}
    if ((own || '/') !== path) fail('search-meta', path, `canonical points to ${canonical}`);
  }
  // A streamed page can carry its Suspense fallback and the finished segment, both with the same
  // heading, until the browser swaps them: count distinct headings.
  const h1 = new Set(
    [...stripNoise(html).matchAll(/<h1[\s>][\s\S]*?<\/h1>/g)].map((m) => toText(m[0])),
  );
  if (h1.size !== 1)
    fail(
      'search-meta',
      path,
      `${h1.size} distinct h1 headings: ${[...h1].join(' | ').slice(0, 120)}`,
    );
}

async function checkNotFound() {
  await pool(CONFIG.notFoundProbes, async (p) => {
    const r = await http(p);
    if (r.status !== 404)
      fail('not-found', p, `unknown slug answered ${r.status || r.error}, expected 404`);
  });
}

async function checkLinks() {
  const all = new Map(); // link -> first page that has it
  for (const pg of pages.values()) for (const l of pg.links) if (!all.has(l)) all.set(l, pg.path);
  // round-robin across patterns so the cap covers every kind of link
  const buckets = new Map();
  for (const l of all.keys()) {
    const k = classify(l);
    if (!buckets.has(k)) buckets.set(k, []);
    if (buckets.get(k).length < CONFIG.linkSamplePerPattern) buckets.get(k).push(l);
  }
  const pick = [];
  for (let i = 0; pick.length < LINK_CAP; i++) {
    let any = false;
    for (const b of buckets.values())
      if (i < b.length && pick.length < LINK_CAP) {
        pick.push(b[i]);
        any = true;
      }
    if (!any) break;
  }
  await pool(pick, async (l) => {
    const known = pages.get(pathOf(l));
    const status =
      known && !l.includes('?') ? known.status : (await http(l, { retries: 0 })).status;
    if (status < 200 || status >= 400)
      fail('links-resolve', l, `answers ${status || 'no response'} (linked from ${all.get(l)})`);
  });
  return { checked: pick.length, distinct: all.size };
}

function checkGraph() {
  const crawled = [...pages.values()].filter((p) => p.status === 200);
  // dead ends
  for (const p of crawled) {
    const need = CONFIG.deadEnd[p.kind];
    if (!need) continue;
    const out = new Set(p.contentLinks.map(classify));
    if (!need.some((k) => out.has(k))) {
      fail(
        'dead-end',
        p.path,
        `${p.kind} page links to none of: ${need.join(', ')} (links to ${[...out].filter((k) => k !== 'other').join(', ') || 'nothing'})`,
      );
    }
  }
  // orphans
  for (const { target, scope } of CONFIG.orphans) {
    const inbound = crawled.filter(
      (p) =>
        p.kind !== target &&
        (scope === 'content' ? p.contentLinks : p.links).some((l) =>
          target.startsWith('/') ? pathOf(l) === target : classify(l) === target,
        ),
    );
    const exists = crawled.some((p) => p.kind === target || p.path === target);
    if (!inbound.length)
      fail(
        'orphan',
        target,
        `no inbound link from any other crawled page (scope ${scope}${exists ? '' : '; target itself not crawled'})`,
      );
  }
}

async function checkSearchIndex() {
  const r = await http(CONFIG.searchIndexPath);
  if (r.status !== 200)
    return fail('search-index', CONFIG.searchIndexPath, `answered ${r.status || r.error}`);
  let items;
  try {
    items = JSON.parse(r.body);
  } catch {
    return fail('search-index', CONFIG.searchIndexPath, 'not valid JSON');
  }
  if (!Array.isArray(items)) return fail('search-index', CONFIG.searchIndexPath, 'not an array');
  const kinds = new Set(items.map((i) => i.k));
  for (const k of CONFIG.searchIndexKinds)
    if (!kinds.has(k))
      fail(
        'search-index',
        CONFIG.searchIndexPath,
        `no items of kind "${k}" (has ${[...kinds].join(', ')})`,
      );
  for (const i of items) {
    if (i.k === 'page' && i.h === '/' && !CONFIG.searchIndexLandingLabel.test(i.l || ''))
      fail('search-index', i.l || '?', 'page item links to "/" but is not the landing');
  }
  const pageItems = items.filter((i) => i.k === 'page' && i.h);
  const rest = spread(
    items.filter((i) => i.k !== 'page' && i.h),
    CONFIG.searchIndexSample,
  );
  await pool([...pageItems, ...rest], async (i) => {
    const known = pages.get(pathOf(i.h));
    const status = known ? known.status : (await http(i.h, { retries: 0 })).status;
    if (status < 200 || status >= 400)
      fail('search-index', i.h, `${i.k} "${i.l}" href answers ${status || 'no response'}`);
  });
}

async function checkConsistency() {
  const v = await load('/vaults');
  if (v.status !== 200) return;
  // product count: /vaults vs overview subtitle
  const listed = v.text.match(CONFIG.listedCount);
  const o = await load('/overview');
  const ov = o.status === 200 ? o.text.match(CONFIG.overviewCount) : null;
  if (!listed) fail('consistency-count', '/vaults', 'no "<n> products" count found');
  else if (!ov) fail('consistency-count', '/overview', 'no "<n> products|vaults" count found');
  else if (listed[1] !== ov[1])
    fail('consistency-count', '/overview', `overview says "${ov[0]}", /vaults says "${listed[0]}"`);
  // TVL: row on /vaults vs detail headline
  const rows = [];
  for (const m of stripNoise(v.content).matchAll(/<tr\b[\s\S]*?<\/tr>/gi)) {
    const href = m[0].match(/href="(\/vaults\/[^"/?]+)"/);
    // The TVL cell and the page headline carry data-metric="tvl", so position in the HTML doesn't matter.
    const cell = m[0].match(/data-metric="tvl"[^>]*>([\s\S]*?)<\/td>/);
    const tvl = cell ? toText(cell[1]).match(CONFIG.money) : null;
    if (href && tvl) rows.push({ path: decodeURI(href[1]), tvl: tvl[0].replace(/\s/g, '') });
  }
  if (!rows.length)
    return fail(
      'consistency-tvl',
      '/vaults',
      'no table rows with a vault link and a $ figure found',
    );
  await pool(spread(rows, CONFIG.consistencySample), async (r) => {
    const d = await load(r.path);
    if (d.status !== 200) return fail('consistency-tvl', r.path, `detail answered ${d.status}`);
    const tag = d.content.match(/<span[^>]*data-metric="tvl"[^>]*>([\s\S]*?)<\/span>/);
    const head = tag ? toText(tag[1]).match(CONFIG.money) : null;
    if (!head) return fail('consistency-tvl', r.path, 'no data-metric="tvl" headline figure');
    const got = head[0].replace(/\s/g, '');
    if (got !== r.tvl)
      fail('consistency-tvl', r.path, `/vaults row shows ${r.tvl}, detail headline shows ${got}`);
  });
}

async function main() {
  const t0 = Date.now();
  log(`site-audit against ${BASE} (n=${N}, link cap ${LINK_CAP})`);
  const urls = await buildUrlSet();
  log(`fetching ${urls.length} pages…`);
  await pool(urls, load);
  // one address page, discovered from links on crawled pages
  const addr = [...pages.values()].flatMap((p) => p.links).find((l) => classify(l) === 'address');
  if (addr) await load(pathOf(addr));
  else
    fail(
      'orphan',
      'address',
      'no /address/<addr> link found on any crawled page, so no address page could be audited',
    );

  for (const p of pages.values()) checkPage(p);
  log('probing unknown slugs…');
  await checkNotFound();
  log('checking links…');
  const linkStats = await checkLinks();
  checkGraph();
  log('checking search index…');
  await checkSearchIndex();
  log('checking consistency…');
  await checkConsistency();

  const summary = {
    base: BASE,
    pages: pages.size,
    links: linkStats,
    seconds: Math.round((Date.now() - t0) / 1000),
    failuresByCheck: Object.fromEntries(
      CHECKS.map((c) => [c, failures.filter((f) => f.check === c).length]),
    ),
    total: failures.length,
  };
  if (JSON_OUT) {
    console.log(JSON.stringify({ summary, failures }, null, 2));
  } else {
    console.log(
      `\nsite-audit ${BASE}: ${pages.size} pages, ${linkStats.checked}/${linkStats.distinct} links, ${summary.seconds}s\n`,
    );
    for (const c of CHECKS) {
      const list = failures.filter((f) => f.check === c);
      console.log(
        `${list.length ? 'FAIL' : 'ok  '}  ${c}${list.length ? ` (${list.length})` : ''}`,
      );
      for (const f of VERBOSE ? list : list.slice(0, 12))
        console.log(`        ${f.page}  ${f.msg}`);
      if (!VERBOSE && list.length > 12)
        console.log(`        … ${list.length - 12} more (--verbose or --json)`);
    }
    console.log(`\n${failures.length ? `${failures.length} failures` : 'all checks passed'}`);
  }
  process.exit(failures.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
