# @bearinginsider/sdk

## 0.2.0

### Minor Changes

- 1de7c67: First release of the TypeScript SDK. Types are generated from the OpenAPI 3.1 document; the client has no runtime dependencies and runs in Node 18+, Bun, Deno, browsers and Cloudflare Workers. Every method returns the full `{ data, meta }` envelope. Failures throw `BearingInsiderError`, and 429 and 5xx answers are retried with backoff.
