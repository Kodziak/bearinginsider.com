import { CHAIN_IDS } from '@bearing/chains';
import {
  ACCOUNTABLE_DISCOVERY,
  ACCOUNTABLE_DISCOVERY_SOURCE,
  LAGOON_DISCOVERY,
  LAGOON_DISCOVERY_SOURCE,
} from '@bearing/core';
import { rpcPool } from '../rpc/pool';
import { AaveMarketsPipeline } from './aave-markets';
import { CompoundMarketsPipeline } from './compound-markets';
import { CurvanceMarketsPipeline } from './curvance-markets';
import { ConcreteVaultsPipeline } from './concrete-vaults';
import { JupiterLendPipeline } from './jupiter-lend';
import { OnchainVaultsPipeline } from './onchain-vaults';
import { AaveReserveHistoryPipeline } from './aave-reserve-history';
import { AccountableApiPipeline } from './accountable-api';
import { AccountableLoansPipeline } from './accountable-loans';
import { AccountableVaultsPipeline } from './accountable-vaults';
import { AtomaHistoryPipeline } from './atoma-history';
import { AtomaVaultsPipeline } from './atoma-vaults';
import { AssetFlowsPipeline } from './asset-flows';
import type { Pipeline, PipelineDeps } from './base';
import { BenchmarksPipeline } from './benchmarks';
import { CoingeckoPegsPipeline } from './coingecko-pegs';
import { CoingeckoSpotPipeline } from './coingecko-spot';
import { ChainlinkTokenPricesPipeline } from './chainlink-token-prices';
import { TokenDexPricesPipeline } from './token-dex-prices';
import { ContractFactsPipeline } from './contract-facts';
import { DerivePipeline } from './derive';
import { DerivedFactsPipeline } from './derived-facts';
import { BackpackSecuritiesPipeline } from './backpack-securities';
import { EquityDexPricesPipeline } from './equity-dex-prices';
import {
  CoinbaseCatalogPipeline,
  EquitySupplyPipeline,
  RobinhoodCatalogPipeline,
} from './equity-issuers';
import { EmberDiscoveryPipeline } from './ember-discovery';
import { EmberVaultsPipeline } from './ember-vaults';
import { ParetoVaultsPipeline } from './pareto-vaults';
import { BlockhouseVaultsPipeline } from './blockhouse-vaults';
import { WildcatMarketsPipeline } from './wildcat-markets';
import { EvmLogsPipeline } from './evm-logs';
import { EulerVaultsPipeline } from './euler-vaults';
import { EvmStatePipeline } from './evm-state';
import { KaminoVaultsPipeline } from './kamino-vaults';
import { LagoonVaultsPipeline } from './lagoon-vaults';
import { VaultDiscoveryPipeline } from './vault-discovery';
import { MerklPipeline } from './merkl';
import { NestVaultsPipeline } from './nest-vaults';
import { PendleMarketsPipeline } from './pendle-markets';
import { MorphoMarketParamsPipeline } from './morpho-market-params';
import { MorphoMarketsPipeline } from './morpho-markets';
import { MorphoVaultHistoryPipeline, MorphoVaultsPipeline } from './morpho-vaults';
import { MorphoVaultsOnchainPipeline } from './morpho-vaults-onchain';
import { MorphoMarketsOnchainPipeline } from './morpho-markets-onchain';
import { MorphoHistoryOnchainPipeline } from './morpho-history-onchain';
import { MorphoDiscoveryPipeline } from './morpho-discovery';
import { SupplyBackfillPipeline } from './supply-backfill';
import { ReferencePricesPipeline } from './reference-prices';
import { SnapshotChangesPipeline } from './snapshot-changes';
import { SnapshotRetentionPipeline } from './snapshot-retention';
import { TbillsPipeline } from './tbills';
import { UpshiftHistoryPipeline } from './upshift-history';
import { UpshiftVaultsPipeline } from './upshift-vaults';
import { VaultTvlHistoryPipeline } from './vault-tvl-history';
import {
  XstocksActionsPipeline,
  XstocksFeedsPipeline,
  XstocksCatalogPipeline,
  XstocksMarketPipeline,
} from './xstocks-api';
import { XstocksSupplyPipeline } from './xstocks-supply';

export function createPipelines(deps: PipelineDeps): Pipeline[] {
  return [
    ...CHAIN_IDS.flatMap((id) => {
      const pool = rpcPool(id, deps.logger);
      return [
        new EvmLogsPipeline(deps, pool, 'forward'),
        new EvmLogsPipeline(deps, pool, 'backfill'),
      ];
    }),
    new AccountableApiPipeline(deps),
    new AccountableLoansPipeline(
      deps,
      new Map(CHAIN_IDS.map((id) => [id, rpcPool(id, deps.logger)])),
    ),
    new AccountableVaultsPipeline(
      deps,
      new Map(CHAIN_IDS.map((id) => [id, rpcPool(id, deps.logger)])),
    ),
    new MorphoMarketsPipeline(deps),
    new MorphoVaultsPipeline(deps),
    new MorphoVaultHistoryPipeline(deps),
    new MorphoDiscoveryPipeline(
      deps,
      new Map(CHAIN_IDS.map((id) => [id, rpcPool(id, deps.logger)])),
    ),
    new MorphoVaultsOnchainPipeline(
      deps,
      new Map(CHAIN_IDS.map((id) => [id, rpcPool(id, deps.logger)])),
    ),
    new MorphoMarketsOnchainPipeline(
      deps,
      new Map(CHAIN_IDS.map((id) => [id, rpcPool(id, deps.logger)])),
    ),
    new MorphoHistoryOnchainPipeline(
      deps,
      new Map(CHAIN_IDS.map((id) => [id, rpcPool(id, deps.logger)])),
    ),
    new MorphoMarketParamsPipeline(
      deps,
      new Map(CHAIN_IDS.map((id) => [id, rpcPool(id, deps.logger)])),
    ),
    new MerklPipeline(deps),
    new AaveMarketsPipeline(deps),
    new CompoundMarketsPipeline(deps),
    new AaveReserveHistoryPipeline(deps),
    new AtomaVaultsPipeline(deps),
    new AtomaHistoryPipeline(deps, rpcPool(42161, deps.logger)),
    new LagoonVaultsPipeline(deps, new Map(CHAIN_IDS.map((id) => [id, rpcPool(id, deps.logger)]))),
    new VaultDiscoveryPipeline(
      deps,
      new Map(CHAIN_IDS.map((id) => [id, rpcPool(id, deps.logger)])),
      {
        name: 'lagoon-discovery',
        source: LAGOON_DISCOVERY_SOURCE,
        config: LAGOON_DISCOVERY,
      },
    ),
    new VaultDiscoveryPipeline(
      deps,
      new Map(CHAIN_IDS.map((id) => [id, rpcPool(id, deps.logger)])),
      {
        name: 'accountable-discovery',
        source: ACCOUNTABLE_DISCOVERY_SOURCE,
        config: ACCOUNTABLE_DISCOVERY,
      },
    ),
    new EulerVaultsPipeline(
      deps,
      new Map([1, 42161, 143].map((id) => [id, rpcPool(id, deps.logger)])),
    ),
    new KaminoVaultsPipeline(deps),
    new UpshiftVaultsPipeline(
      deps,
      new Map([...CHAIN_IDS, 8453].map((id) => [id, rpcPool(id, deps.logger)])),
    ),
    new UpshiftHistoryPipeline(deps),
    new NestVaultsPipeline(
      deps,
      new Map([98866, 1, 143].map((id) => [id, rpcPool(id, deps.logger)])),
    ),
    new EmberDiscoveryPipeline(
      deps,
      new Map([1, 143, 8453].map((id) => [id, rpcPool(id, deps.logger)])),
    ),
    new EmberVaultsPipeline(
      deps,
      new Map([...CHAIN_IDS, 8453].map((id) => [id, rpcPool(id, deps.logger)])),
    ),
    new ParetoVaultsPipeline(deps, rpcPool(1, deps.logger)),
    new BlockhouseVaultsPipeline(deps, rpcPool(1, deps.logger)),
    new WildcatMarketsPipeline(
      deps,
      new Map([1, 9745].map((id) => [id, rpcPool(id, deps.logger)])),
    ),
    new JupiterLendPipeline(deps),
    new CurvanceMarketsPipeline(deps),
    new ConcreteVaultsPipeline(deps),
    new OnchainVaultsPipeline(
      deps,
      new Map([1, 42161, 143].map((id) => [id, rpcPool(id, deps.logger)])),
    ),
    new PendleMarketsPipeline(
      deps,
      new Map([1, 42161, 143].map((id) => [id, rpcPool(id, deps.logger)])),
    ),
    new XstocksCatalogPipeline(deps),
    new XstocksMarketPipeline(deps),
    new XstocksActionsPipeline(deps),
    new XstocksFeedsPipeline(deps),
    new XstocksSupplyPipeline(deps),
    new RobinhoodCatalogPipeline(deps),
    new CoinbaseCatalogPipeline(deps),
    new EquitySupplyPipeline(deps),
    new EquityDexPricesPipeline(deps),
    new BackpackSecuritiesPipeline(deps),
    new SupplyBackfillPipeline(deps),
    new VaultTvlHistoryPipeline(deps),
    new BenchmarksPipeline(deps),
    new TbillsPipeline(deps),
    new CoingeckoPegsPipeline(deps),
    new CoingeckoSpotPipeline(deps),
    new ReferencePricesPipeline(deps, rpcPool(1, deps.logger)),
    new ChainlinkTokenPricesPipeline(
      deps,
      rpcPool(1, deps.logger),
      new Map([[143, rpcPool(143, deps.logger)]]),
    ),
    new TokenDexPricesPipeline(deps),
    new ContractFactsPipeline(
      deps,
      CHAIN_IDS.map((id) => rpcPool(id, deps.logger)),
    ),
    new EvmStatePipeline(deps),
    new AssetFlowsPipeline(deps),
    new DerivePipeline(deps),
    new SnapshotChangesPipeline(deps),
    new DerivedFactsPipeline(deps, new Map(CHAIN_IDS.map((id) => [id, rpcPool(id, deps.logger)]))),
    new SnapshotRetentionPipeline(deps),
  ];
}
