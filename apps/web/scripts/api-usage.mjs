#!/usr/bin/env node
// API usage for the last 24 h from Workers Analytics Engine (dataset bearinginsider_api).
// Needs CLOUDFLARE_API_TOKEN with "Account Analytics: Read". Usage: node scripts/api-usage.mjs [hours]
// Columns: blob1 path, blob2 class, blob3 status, blob4 country, blob5 key name; double1 ms, double2 limited.
const ACCOUNT_ID = 'd37261ed0c32956e50d5d3a7119b4645';
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) {
  console.error('Set CLOUDFLARE_API_TOKEN (needs Account Analytics: Read).');
  process.exit(1);
}
const hours = Math.max(1, Math.min(168, Number(process.argv[2]) || 24));

async function sql(query) {
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/analytics_engine/sql`,
    { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: query },
  );
  const text = await res.text();
  if (!res.ok) throw new Error(`Analytics Engine ${res.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text).data ?? [];
}

const since = `timestamp > NOW() - INTERVAL '${hours}' HOUR`;
// _sample_interval weights each row: Analytics Engine may sample under load.
const [tot] = await sql(
  `SELECT SUM(_sample_interval) AS requests, SUM(_sample_interval * double2) AS limited FROM bearinginsider_api WHERE ${since}`,
);
const requests = Number(tot?.requests ?? 0);
const limited = Number(tot?.limited ?? 0);
console.log(
  `Last ${hours} h: ${requests} requests, ${limited} rate limited (${requests ? ((limited / requests) * 100).toFixed(1) : '0.0'}%)`,
);

const top = await sql(
  `SELECT blob1 AS path, SUM(_sample_interval) AS requests FROM bearinginsider_api WHERE ${since} GROUP BY path ORDER BY requests DESC LIMIT 10`,
);
console.log('\nTop paths');
for (const r of top) console.log(`  ${String(r.requests).padStart(8)}  ${r.path}`);

const keys = await sql(
  `SELECT blob5 AS key, SUM(_sample_interval) AS requests FROM bearinginsider_api WHERE ${since} AND blob5 != '' GROUP BY key ORDER BY requests DESC LIMIT 10`,
);
if (keys.length) {
  console.log('\nTop keys');
  for (const r of keys) console.log(`  ${String(r.requests).padStart(8)}  ${r.key}`);
}
