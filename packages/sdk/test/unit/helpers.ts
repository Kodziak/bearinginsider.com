import type { FetchLike } from '../../src/http';

export interface Call {
  url: string;
  init: RequestInit;
}

export const meta = {
  source: 'test',
  asOf: '2026-12-08T00:00:00.000Z',
  generatedAt: '2026-12-08T00:00:01.000Z',
  docs: 'https://bearinginsider.com/docs/api',
};

export function json(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });
}

/** A fake fetch that answers from a queue (or a function) and records calls. */
export function fakeFetch(responder: (call: Call, n: number) => Response | Promise<Response>): {
  fetch: FetchLike;
  calls: Call[];
} {
  const calls: Call[] = [];
  const fetch: FetchLike = async (url, init = {}) => {
    const call = { url, init };
    calls.push(call);
    return responder(call, calls.length - 1);
  };
  return { fetch, calls };
}

export function errorBody(code: string, message = 'nope', issues?: unknown) {
  return { error: { code, message, ...(issues ? { issues } : {}) } };
}
