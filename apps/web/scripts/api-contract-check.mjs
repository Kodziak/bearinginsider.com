// Live contract check: hits every /api/v1 endpoint of a running site and validates the answers
// against the zod schemas of @bearing/core/api. Also checks the size caps.
//
//   bun apps/web/scripts/api-contract-check.mjs [baseUrl]      (default http://localhost:3000)
//
// The API must be public (API_PUBLIC in src/lib/site.ts) and the site must reach its database.
// Run it with bun: the schemas are TypeScript.
import { API_OPERATIONS, MAX_QUERY_BYTES, RESPONSE_SCHEMAS } from '@bearing/core/api';

const base = (process.argv[2] ?? process.env.API_BASE ?? 'http://localhost:3000').replace(
  /\/+$/,
  '',
);
let failed = 0;
const ok = (name) => console.log(`  ok    ${name}`);
const bad = (name, why) => {
  failed++;
  console.log(`  FAIL  ${name}\n        ${String(why).split('\n').join('\n        ')}`);
};

async function get(path) {
  const res = await fetch(`${base}${path}`, {
    headers: { 'user-agent': 'bearing-contract-check' },
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json, text };
}

/** Parse and compare: zod strips unknown keys, so a field missing from the schema shows as a diff. */
function validate(name, schema, json) {
  const r = schema.safeParse(json);
  if (!r.success) return bad(name, JSON.stringify(r.error.issues.slice(0, 5), null, 2));
  const extra = diff(json, r.data, '');
  if (extra.length)
    return bad(name, `fields the schema does not describe: ${extra.slice(0, 8).join(', ')}`);
  ok(name);
}
function diff(a, b, path) {
  if (Array.isArray(a)) return a.flatMap((x, i) => diff(x, b?.[i], `${path}[${i}]`));
  if (a && typeof a === 'object')
    return Object.keys(a).flatMap((k) =>
      b && k in b ? diff(a[k], b[k], `${path}.${k}`) : [`${path}.${k}`],
    );
  return [];
}

async function endpoint(path, label = path) {
  const r = await get(path);
  if (r.status !== 200) return (bad(label, `HTTP ${r.status}: ${r.text.slice(0, 200)}`), null);
  return r.json;
}

console.log(`Checking ${base}`);
const schemaOf = (p) => RESPONSE_SCHEMAS[p];

const vaults = await endpoint('/api/v1/vaults?limit=5');
if (vaults) validate('GET /vaults', schemaOf('/api/v1/vaults'), vaults);
const slug = vaults?.data?.[0]?.slug;
const markets = await endpoint('/api/v1/markets?limit=500');
if (markets) validate('GET /markets', schemaOf('/api/v1/markets'), markets);
const reserve = markets?.data?.find((m) => m.protocol === 'tydro');
const marketId = markets?.data?.[0]?.id;

const targets = {
  '/api/v1/vaults/{slug}': slug && `/api/v1/vaults/${slug}`,
  '/api/v1/vaults/{slug}/history': slug && `/api/v1/vaults/${slug}/history`,
  '/api/v1/vaults/{slug}/returns': slug && `/api/v1/vaults/${slug}/returns`,
  '/api/v1/markets/{id}': marketId && `/api/v1/markets/${encodeURIComponent(marketId)}`,
  '/api/v1/markets/aave/{id}/history':
    reserve && `/api/v1/markets/aave/${encodeURIComponent(reserve.id)}/history`,
  '/api/v1/events': '/api/v1/events?limit=5',
  '/api/v1/incidents/curated': '/api/v1/incidents/curated',
  '/api/v1/providers': '/api/v1/providers',
  '/api/v1/overview': '/api/v1/overview?history=90d',
  '/api/v1/benchmarks': '/api/v1/benchmarks',
};
for (const op of API_OPERATIONS) {
  if (op.path === '/api/v1/vaults' || op.path === '/api/v1/markets') continue;
  const url = targets[op.path];
  if (!url) {
    bad(`GET ${op.path}`, 'no id to test with (the list it comes from failed)');
    continue;
  }
  const json = await endpoint(url, `GET ${url}`);
  if (json) validate(`GET ${url}`, schemaOf(op.path), json);
}
if (slug) {
  for (const metric of ['tvl', 'flows']) {
    const u = `/api/v1/vaults/${slug}/history?metric=${metric}`;
    const json = await endpoint(u, `GET ${u}`);
    if (json) validate(`GET ${u}`, schemaOf('/api/v1/vaults/{slug}/history'), json);
  }
}

// Every list answers with total, limit and offset in meta.
for (const p of [
  '/api/v1/vaults',
  '/api/v1/markets',
  '/api/v1/events',
  '/api/v1/incidents/curated',
  '/api/v1/providers',
]) {
  const r = await get(p);
  const m = r.json?.meta;
  if (r.status === 200 && m && Number.isInteger(m.total) && m.limit === 50 && m.offset === 0)
    ok(`${p}: default limit 50, total and offset`);
  else bad(`${p}: paging meta`, JSON.stringify(m));
}

// Size caps.
async function expectStatus(name, path, status) {
  const r = await get(path);
  if (r.status === status) ok(`${name}: ${status}`);
  else bad(name, `expected ${status}, got ${r.status}: ${r.text.slice(0, 200)}`);
}
await expectStatus('limit=501', '/api/v1/vaults?limit=501', 400);
await expectStatus(
  'query over 2 KB',
  `/api/v1/vaults?provider=${'x'.repeat(MAX_QUERY_BYTES)}`,
  414,
);
await expectStatus(
  'query over 2 KB on openapi.json',
  `/api/v1/openapi.json?x=${'x'.repeat(MAX_QUERY_BYTES)}`,
  414,
);
if (slug) {
  await expectStatus(
    'history over two years',
    `/api/v1/vaults/${slug}/history?from=2020-01-01&to=2026-12-01`,
    400,
  );
  await expectStatus('unknown vault', '/api/v1/vaults/does-not-exist', 404);
}

const doc = await endpoint('/api/v1/openapi.json');
if (doc?.openapi === '3.1.0') ok('GET /openapi.json is OpenAPI 3.1');
else bad('GET /openapi.json', 'not an OpenAPI 3.1 document');

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
