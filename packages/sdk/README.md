# @bearinginsider/sdk

TypeScript client for the [BearingInsider](https://bearinginsider.com) API: facts on tokenized yield products and lending markets. Every number comes with its source and as-of time. Facts with source and as-of, not investment advice: there are no ratings, scores or recommendations.

- Zero runtime dependencies. Uses the global `fetch` and `AbortController`.
- Runs in Node 18+, Bun, Deno, browsers and Cloudflare Workers.
- Types are generated from the API's OpenAPI 3.1 document.
- ESM and CommonJS, with type declarations.

## Install

```sh
npm install @bearinginsider/sdk
# or: bun add @bearinginsider/sdk, pnpm add @bearinginsider/sdk
```

## Quick start

```ts
import { BearingInsider } from '@bearinginsider/sdk';

const bi = new BearingInsider();
const { data, meta } = await bi.vaults.list({ provider: 'midas', sort: 'apy', limit: 5 });
console.log(data[0]?.name, data[0]?.netApy, `source: ${meta.source}, as of ${meta.asOf}`);
```

Rates are fractions: `0.0642` is 6.42%. An unknown value is `null`, never zero. See the [API docs](https://bearinginsider.com/docs/api) for every field.

## Client options

```ts
const bi = new BearingInsider({
  baseUrl: 'https://bearinginsider.com', // default
  apiKey: process.env.BI_API_KEY, // optional, sent as x-api-key
  fetch: customFetch, // optional
  timeoutMs: 15000, // per attempt, default 15000
  maxRetries: 2, // default 2
  retryDelayMs: 500, // backoff base, default 500
  userAgent: 'my-app/1.0', // default bearinginsider-sdk/<version>
});
```

The `user-agent` header is not sent in browsers, which forbid it.

## Methods

Every method returns the full `{ data, meta }` envelope, typed. `meta` always has `source`, `asOf`, `generatedAt` and `docs`. List endpoints add `total`, `limit` and `offset`. Every method that takes params also accepts `signal` in them, and the ones that take only a path id take `{ signal }` as the second argument.

### Vaults

```ts
await bi.vaults.list({
  provider: 'morpho',
  category: 'lending',
  chain: 1,
  minTvl: 1e6,
  denomination: 'USD',
  sort: 'tvl',
  order: 'desc',
  limit: 50,
  offset: 0,
});
await bi.vaults.get('midas-mfone'); // summary, yield basis, access, holders, contract facts
await bi.vaults.history('midas-mfone', { metric: 'price', from: '2026-11-01', to: '2026-12-01' }); // price | tvl | flows
await bi.vaults.returns('midas-mfone'); // returns over fixed windows (no query params)
```

### Markets

```ts
await bi.markets.list({ protocol: 'morpho', chain: 1, minSupplyUsd: 1e6, sort: 'supplyApy' });
await bi.markets.get('57073:0x0200c29006150606b650577bbe7b6248f58470c1'); // chainId:address; the dashed form works too
await bi.markets.history('57073:0x0200c29006150606b650577bbe7b6248f58470c1', {
  from: '2026-11-01',
}); // Tydro (Aave v3) reserves
```

Ids contain a colon; the SDK encodes path parameters for you.

### Events, incidents, providers

```ts
await bi.events.list({ provider: 'midas', category: 'incident', since: '2026-11-01' }); // detected incidents and changes
await bi.incidents.curated({ provider: 'morpho' }); // documented incidents with sources
await bi.providers.list();
```

### Overview, benchmarks, OpenAPI

```ts
await bi.overview({ history: '90d' }); // tracked TVL by provider, category and chain
await bi.benchmarks({ series: true, from: '2026-01-01' }); // 3-month T-bill and SOFR
await bi.openapi(); // the OpenAPI 3.1 document, as plain JSON
```

### Pagination

`vaults`, `markets`, `events`, `incidents` and `providers` each have `iterate(params)`, which yields items and fetches the next page when needed, and `pages(params)`, which yields whole `{ data, meta }` envelopes.

```ts
for await (const vault of bi.vaults.iterate({ provider: 'morpho' })) {
  console.log(vault.slug, vault.tvlUsd);
}

for await (const page of bi.events.pages({ since: '2026-11-01', limit: 100 })) {
  console.log(page.meta.total, page.data.length);
}
```

The page size is `limit` (default 100 when iterating, at most 500). Breaking out of the loop stops fetching.

## Errors

Anything but a 2xx answer throws `BearingInsiderError`:

```ts
import { BearingInsiderError } from '@bearinginsider/sdk';

try {
  await bi.vaults.get('nope');
} catch (error) {
  if (error instanceof BearingInsiderError) {
    error.status; // HTTP status, or 0 when there was no response
    error.code; // 'not_found', 'invalid_request', 'rate_limited', ... or 'network_error', 'timeout', 'aborted'
    error.message;
    error.issues; // per-parameter problems on invalid_request
    error.retryAfter; // seconds, when the server sent retry-after
    error.requestUrl;
  }
}
```

API codes: `invalid_request` (400), `invalid_key` (401), `not_found` (404), `method_not_allowed` (405), `uri_too_long` (414), `rate_limited` (429), `internal_error` (500), `unavailable` (503). The SDK adds `network_error`, `timeout`, `aborted` (you aborted via `signal`) and `invalid_response` (a 2xx answer that is not JSON).

## Retries, timeouts and cancellation

- Retried: 429, 500, 502, 503, 504, network errors and timeouts, up to `maxRetries` times (default 2).
- Backoff is exponential with jitter. When the server sends `retry-after` (seconds), it is used instead, capped at 60 seconds.
- Other 4xx answers are never retried.
- `timeoutMs` applies to each attempt, including reading the body.
- Pass `signal` to cancel a call, including while it waits to retry:

```ts
const controller = new AbortController();
const pending = bi.vaults.list({ signal: controller.signal });
controller.abort(); // rejects with code 'aborted'
```

## Rate limits

Without a key the per-IP limits are 60 requests per minute for standard endpoints and 20 per minute for heavy ones. Keys are optional. When you go over, the API answers 429 with `retry-after`, and the SDK waits and retries for you.

## Types

Types are exported next to the client:

```ts
import type {
  Vault,
  VaultDetail,
  VaultHistory,
  Returns,
  Market,
  MarketDetail,
  Event,
  CuratedIncident,
  Provider,
  Overview,
  Benchmarks,
  Meta,
  ApiErrorBody,
  VaultListParams,
} from '@bearinginsider/sdk';
```

The raw generated `paths`, `components` and `operations` are exported too.

## Attribution

If you show this data, please credit it: [Data: BearingInsider](https://bearinginsider.com).

## Not investment advice

The data is facts with source and as-of time, not investment advice. BearingInsider does not rate, score or recommend any product.

## Licence

MIT, Syncra Labs sp. z o.o. See `LICENSE`.
