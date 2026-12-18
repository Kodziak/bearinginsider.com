/**
 * Loan and collateral token of each Morpho Blue market a tracked vault allocates to, read on-chain
 * from Morpho Blue's idToMarketParams. Market params never change after creation, so the indexer
 * reads each id once and carries the map forward; one api_snapshots row (MORPHO_MARKET_PARAMS_SOURCE)
 * holds all of it and only the newest row is kept.
 */

export const MORPHO_MARKET_PARAMS_SOURCE = 'morpho:market-params';

/** Morpho Blue, from https://docs.morpho.org/developers/contracts/addresses.md (checked 2026-12-04). */
export const MORPHO_BLUE_ADDRESS: Record<number, `0x${string}`> = {
  1: '0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb',
  42161: '0x6c247b1F6182318877311737BaC0844bAa518F5e',
  143: '0xD5D960E8C380B724a48AC59E2DfF1b2CB4a1eAee',
};

export interface MorphoMarketTokens {
  /** Lowercase addresses. collateral is null for an idle market (zero address). */
  loan: string;
  collateral: string | null;
}

export interface MorphoMarketParamsSnapshot {
  /** `${chainId}:${lowercase market id}` -> tokens. */
  params: Record<string, MorphoMarketTokens>;
}

export const morphoMarketKey = (chainId: number, marketId: string) =>
  `${chainId}:${marketId.toLowerCase()}`;

/**
 * The Morpho Read API pipelines are optional cross-checks: on-chain rows (sources 'morpho',
 * 'morpho:history', 'morpho:vaults') are what the site reads. The API pipelines run only with
 * MORPHO_API_CROSSCHECK=1 and write to these sources instead, so an API row never replaces an
 * on-chain one.
 */
export const MORPHO_API_MARKETS_SOURCE = 'morpho:api';
export const MORPHO_API_HISTORY_SOURCE = 'morpho:history:api';
export const MORPHO_API_VAULTS_SOURCE = 'morpho:vaults:api';
export const morphoApiCrosscheck = (env: Record<string, string | undefined> = process.env) =>
  env.MORPHO_API_CROSSCHECK === '1';
