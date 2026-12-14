import type { components, operations } from './generated/schema';

type Schemas = components['schemas'];
type Query<Op extends keyof operations> = operations[Op]['parameters'] extends { query?: infer Q }
  ? NonNullable<Q>
  : never;

/** Per-call options accepted by every method, merged into its params object. */
export interface RequestOptions {
  /** Abort this call. Aborted calls reject with `BearingInsiderError` (code `aborted`). */
  signal?: AbortSignal | undefined;
}

// Data types
export type Vault = Schemas['VaultRow'];
export type VaultDetail = Schemas['VaultDetail'];
export type VaultHistory = Schemas['VaultHistoryResponse']['data'];
export type VaultHistoryPoint = VaultHistory[number];
export type Returns = Schemas['VaultReturns'];
export type Market = Schemas['Market'];
export type MarketDetail = Schemas['Market'];
export type ReserveHistory = Schemas['ReserveHistoryResponse']['data'];
export type Event = Schemas['Event'];
export type CuratedIncident = Schemas['CuratedIncident'];
export type Provider = Schemas['Provider'];
export type Overview = Schemas['Overview'];
export type Benchmarks = Schemas['Benchmarks'];

// Envelopes: { data, meta }
export type VaultListResponse = Schemas['VaultListResponse'];
export type VaultResponse = Schemas['VaultResponse'];
export type VaultHistoryResponse = Schemas['VaultHistoryResponse'];
export type VaultReturnsResponse = Schemas['VaultReturnsResponse'];
export type MarketListResponse = Schemas['MarketListResponse'];
export type MarketResponse = Schemas['MarketResponse'];
export type ReserveHistoryResponse = Schemas['ReserveHistoryResponse'];
export type EventListResponse = Schemas['EventListResponse'];
export type CuratedListResponse = Schemas['CuratedListResponse'];
export type ProviderListResponse = Schemas['ProviderListResponse'];
export type OverviewResponse = Schemas['OverviewResponse'];
export type BenchmarksResponse = Schemas['BenchmarksResponse'];

/** The keys every response carries in `meta`: source, as-of, build time and docs link. */
export type Meta = Pick<VaultListResponse['meta'], 'source' | 'asOf' | 'generatedAt' | 'docs'>;
/** `meta` of a paged list: adds `total`, `limit` and `offset`. */
export type ListMeta = Meta & Pick<VaultListResponse['meta'], 'total' | 'limit' | 'offset'>;

/** The error body the API sends on non-2xx. */
export type ApiErrorBody = Schemas['Error'];
export type ApiErrorCode = ApiErrorBody['error']['code'];
export type ApiErrorIssue = NonNullable<ApiErrorBody['error']['issues']>[number];

// Query params
export type VaultListParams = Query<'listVaults'>;
export type VaultHistoryParams = Query<'getVaultHistory'>;
export type MarketListParams = Query<'listMarkets'>;
export type ReserveHistoryParams = Query<'getReserveHistory'>;
export type EventListParams = Query<'listEvents'>;
export type CuratedIncidentParams = Query<'listCuratedIncidents'>;
export type ProviderListParams = Query<'listProviders'>;
export type OverviewParams = Query<'getOverview'>;
/** `series` also accepts a boolean (the API wants the strings "true" or "false"). */
export type BenchmarksParams = Omit<Query<'getBenchmarks'>, 'series'> & {
  series?: boolean | 'true' | 'false';
};

/** A page of any list endpoint. */
export interface Paged<T> {
  data: T[];
  meta: ListMeta;
}
