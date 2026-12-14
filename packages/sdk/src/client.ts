import { type FetchLike, type HttpConfig, request } from './http';
import type {
  BenchmarksParams,
  BenchmarksResponse,
  CuratedIncidentParams,
  CuratedListResponse,
  CuratedIncident,
  Event,
  EventListParams,
  EventListResponse,
  Market,
  MarketListParams,
  MarketListResponse,
  MarketResponse,
  OverviewParams,
  OverviewResponse,
  Paged,
  Provider,
  ProviderListParams,
  ProviderListResponse,
  ReserveHistoryParams,
  ReserveHistoryResponse,
  RequestOptions,
  Vault,
  VaultHistoryParams,
  VaultHistoryResponse,
  VaultListParams,
  VaultListResponse,
  VaultResponse,
  VaultReturnsResponse,
} from './types';
import { VERSION } from './version';

export interface BearingInsiderOptions {
  /** Default `https://bearinginsider.com`. */
  baseUrl?: string;
  /** Optional. Sent as `x-api-key`. Without one the per-IP limits apply. */
  apiKey?: string;
  /** Custom fetch, for tests or runtimes without a global one. */
  fetch?: FetchLike;
  /** Per attempt, including reading the body. Default 15000. */
  timeoutMs?: number;
  /** Retries after the first attempt. Default 2. */
  maxRetries?: number;
  /** Base of the exponential backoff in ms, used when there is no `retry-after`. Default 500. */
  retryDelayMs?: number;
  /** Default `bearinginsider-sdk/<version>`. Skipped in browsers, which forbid it. */
  userAgent?: string;
}

const enc = encodeURIComponent;
const PAGE_SIZE = 100;

type Params<P> = (P & RequestOptions) | undefined;

function split<P extends object>(
  params: Params<P>,
): { query: Omit<P, 'signal'> | undefined; signal: AbortSignal | undefined } {
  if (!params) return { query: undefined, signal: undefined };
  const { signal, ...query } = params as P & RequestOptions;
  return { query: query as Omit<P, 'signal'>, signal };
}

export class BearingInsider {
  readonly vaults: VaultsApi;
  readonly markets: MarketsApi;
  readonly events: EventsApi;
  readonly incidents: IncidentsApi;
  readonly providers: ProvidersApi;
  readonly #cfg: HttpConfig;

  constructor(options: BearingInsiderOptions = {}) {
    const globalFetch = (input: string, init?: RequestInit) => globalThis.fetch(input, init);
    this.#cfg = {
      baseUrl: (options.baseUrl ?? 'https://bearinginsider.com').replace(/\/+$/, ''),
      apiKey: options.apiKey,
      fetch: options.fetch ?? globalFetch,
      timeoutMs: options.timeoutMs ?? 15_000,
      maxRetries: Math.max(0, options.maxRetries ?? 2),
      retryDelayMs: options.retryDelayMs ?? 500,
      userAgent: options.userAgent ?? `bearinginsider-sdk/${VERSION}`,
      random: Math.random,
    };
    const get = <T>(path: string, query: object | undefined, signal: AbortSignal | undefined) =>
      request<T>(this.#cfg, path, query, signal);
    this.#get = get;
    this.vaults = new VaultsApi(get);
    this.markets = new MarketsApi(get);
    this.events = new EventsApi(get);
    this.incidents = new IncidentsApi(get);
    this.providers = new ProvidersApi(get);
  }

  readonly #get: Getter;

  /** Tracked TVL by provider, category and chain, median APY. */
  overview(params?: Params<OverviewParams>): Promise<OverviewResponse> {
    const { query, signal } = split(params);
    return this.#get('/api/v1/overview', query, signal);
  }

  /** 3-month T-bill and SOFR. */
  benchmarks(params?: Params<BenchmarksParams>): Promise<BenchmarksResponse> {
    const { query, signal } = split(params);
    return this.#get('/api/v1/benchmarks', query, signal);
  }

  /** The OpenAPI 3.1 document the API serves. */
  openapi(options?: RequestOptions): Promise<Record<string, unknown>> {
    return this.#get('/api/v1/openapi.json', undefined, options?.signal);
  }
}

type Getter = <T>(
  path: string,
  query: object | undefined,
  signal: AbortSignal | undefined,
) => Promise<T>;

/** Walks a paged list endpoint, one envelope per page. */
async function* pages<
  E extends Paged<unknown>,
  P extends { limit?: number | undefined; offset?: number | undefined },
>(
  fetchPage: (params: P & RequestOptions) => Promise<E>,
  params: (P & RequestOptions) | undefined,
): AsyncGenerator<E, void, undefined> {
  const limit = params?.limit ?? PAGE_SIZE;
  let offset = params?.offset ?? 0;
  for (;;) {
    const page = await fetchPage({ ...params, limit, offset } as P & RequestOptions);
    yield page;
    offset += page.data.length;
    if (page.data.length === 0 || offset >= page.meta.total) return;
  }
}

async function* items<E extends Paged<unknown>>(
  source: AsyncGenerator<E, void, undefined>,
): AsyncGenerator<E['data'][number], void, undefined> {
  for await (const page of source) yield* page.data as E['data'][number][];
}

export class VaultsApi {
  constructor(private readonly send: Getter) {}

  list(params?: Params<VaultListParams>): Promise<VaultListResponse> {
    const { query, signal } = split(params);
    return this.send('/api/v1/vaults', query, signal);
  }

  /** One vault by slug, for example `midas-mfone`. */
  get(slug: string, options?: RequestOptions): Promise<VaultResponse> {
    return this.send(`/api/v1/vaults/${enc(slug)}`, undefined, options?.signal);
  }

  /** Daily series: price (default), tvl or flows. */
  history(slug: string, params?: Params<VaultHistoryParams>): Promise<VaultHistoryResponse> {
    const { query, signal } = split(params);
    return this.send(`/api/v1/vaults/${enc(slug)}/history`, query, signal);
  }

  /** Returns over fixed windows. The API takes no query parameters here. */
  returns(slug: string, options?: RequestOptions): Promise<VaultReturnsResponse> {
    return this.send(`/api/v1/vaults/${enc(slug)}/returns`, undefined, options?.signal);
  }

  /** Every page as its own `{ data, meta }` envelope. */
  pages(params?: Params<VaultListParams>): AsyncGenerator<VaultListResponse, void, undefined> {
    return pages((p) => this.list(p), params);
  }

  /** Every vault that matches, fetched page by page. */
  iterate(params?: Params<VaultListParams>): AsyncGenerator<Vault, void, undefined> {
    return items(this.pages(params));
  }
}

export class MarketsApi {
  constructor(private readonly send: Getter) {}

  list(params?: Params<MarketListParams>): Promise<MarketListResponse> {
    const { query, signal } = split(params);
    return this.send('/api/v1/markets', query, signal);
  }

  /** One market or reserve. Ids look like `57073:0x0200...`; `chainId-address` also works. */
  get(id: string, options?: RequestOptions): Promise<MarketResponse> {
    return this.send(`/api/v1/markets/${enc(id)}`, undefined, options?.signal);
  }

  /** Samples of a Tydro (Aave v3) reserve: APYs, utilization, supplied and borrowed. */
  history(id: string, params?: Params<ReserveHistoryParams>): Promise<ReserveHistoryResponse> {
    const { query, signal } = split(params);
    return this.send(`/api/v1/markets/aave/${enc(id)}/history`, query, signal);
  }

  pages(params?: Params<MarketListParams>): AsyncGenerator<MarketListResponse, void, undefined> {
    return pages((p) => this.list(p), params);
  }

  iterate(params?: Params<MarketListParams>): AsyncGenerator<Market, void, undefined> {
    return items(this.pages(params));
  }
}

export class EventsApi {
  constructor(private readonly send: Getter) {}

  list(params?: Params<EventListParams>): Promise<EventListResponse> {
    const { query, signal } = split(params);
    return this.send('/api/v1/events', query, signal);
  }

  pages(params?: Params<EventListParams>): AsyncGenerator<EventListResponse, void, undefined> {
    return pages((p) => this.list(p), params);
  }

  iterate(params?: Params<EventListParams>): AsyncGenerator<Event, void, undefined> {
    return items(this.pages(params));
  }
}

export class IncidentsApi {
  constructor(private readonly send: Getter) {}

  /** Documented incidents, each with sources and a verified-on day. */
  curated(params?: Params<CuratedIncidentParams>): Promise<CuratedListResponse> {
    const { query, signal } = split(params);
    return this.send('/api/v1/incidents/curated', query, signal);
  }

  pages(
    params?: Params<CuratedIncidentParams>,
  ): AsyncGenerator<CuratedListResponse, void, undefined> {
    return pages((p) => this.curated(p), params);
  }

  iterate(
    params?: Params<CuratedIncidentParams>,
  ): AsyncGenerator<CuratedIncident, void, undefined> {
    return items(this.pages(params));
  }
}

export class ProvidersApi {
  constructor(private readonly send: Getter) {}

  list(params?: Params<ProviderListParams>): Promise<ProviderListResponse> {
    const { query, signal } = split(params);
    return this.send('/api/v1/providers', query, signal);
  }

  pages(
    params?: Params<ProviderListParams>,
  ): AsyncGenerator<ProviderListResponse, void, undefined> {
    return pages((p) => this.list(p), params);
  }

  iterate(params?: Params<ProviderListParams>): AsyncGenerator<Provider, void, undefined> {
    return items(this.pages(params));
  }
}
