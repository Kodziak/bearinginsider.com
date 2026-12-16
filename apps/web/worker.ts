// The Worker's entry: OpenNext's generated handler behind the page cache (src/edge/html-cache.ts).
// @ts-ignore: written by `bun run cf:build`
import openNext from './.open-next/worker.js';
import { servePage } from './src/edge/html-cache';
import { httpsRedirect, withHsts } from './src/edge/https';

interface Env {
  CF_VERSION_METADATA?: { id: string };
}
interface Context {
  waitUntil(work: Promise<unknown>): void;
  passThroughOnException(): void;
}

function serve(request: Request, env: Env, ctx: Context): Promise<Response> {
  const render = (r: Request): Promise<Response> => openNext.fetch(r, env, ctx);
  const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
  const version = env.CF_VERSION_METADATA?.id;
  // Without a version a page of an earlier deploy could be served, so there is no cache.
  if (!cache || !version) return render(request);
  return servePage(request, { cache, version, render, later: (w) => ctx.waitUntil(w) });
}

const worker = {
  async fetch(request: Request, env: Env, ctx: Context): Promise<Response> {
    // http:// answered 200 before, and Search Console had picked up http URLs.
    const toHttps = httpsRedirect(request);
    if (toHttps) return toHttps;
    return withHsts(request, await serve(request, env, ctx));
  },
};

export default worker;
