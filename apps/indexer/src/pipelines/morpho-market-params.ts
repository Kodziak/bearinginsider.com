import {
  MORPHO_BLUE_ADDRESS,
  MORPHO_MARKET_PARAMS_SOURCE,
  MORPHO_VAULTS_SOURCE,
  morphoMarketKey,
  type MorphoMarketParamsSnapshot,
} from '@bearing/core';
import { apiSnapshots } from '@bearing/db';
import { desc, eq } from 'drizzle-orm';
import type { Abi } from 'viem';
import type { RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';

const ZERO = '0x0000000000000000000000000000000000000000';
const BATCH = 200;

const ABI = [
  {
    type: 'function',
    name: 'idToMarketParams',
    stateMutability: 'view',
    inputs: [{ name: 'id', type: 'bytes32' }],
    outputs: [
      { name: 'loanToken', type: 'address' },
      { name: 'collateralToken', type: 'address' },
      { name: 'oracle', type: 'address' },
      { name: 'irm', type: 'address' },
      { name: 'lltv', type: 'uint256' },
    ],
  },
] as const satisfies Abi;

interface VaultsPayload {
  vaults?: { chainId: number; allocations?: { marketId: string }[] }[];
}

/**
 * Loan and collateral token addresses for every market the tracked Morpho vaults allocate to, read
 * from Morpho Blue on-chain (idToMarketParams). Params are immutable, so known ids are never read
 * again; a snapshot is written only when the map grows.
 */
export class MorphoMarketParamsPipeline extends Pipeline {
  readonly name = 'morpho-market-params';
  readonly intervalMs = 60 * 60_000;

  constructor(
    deps: PipelineDeps,
    private readonly pools: Map<number, RpcPool>,
  ) {
    super(deps);
  }

  private async latest<T>(source: string): Promise<T | undefined> {
    const [row] = await this.db
      .select({ payload: apiSnapshots.payload })
      .from(apiSnapshots)
      .where(eq(apiSnapshots.source, source))
      .orderBy(desc(apiSnapshots.fetchedAt))
      .limit(1);
    return row?.payload as T | undefined;
  }

  async poll(): Promise<void> {
    const vaults = await this.latest<VaultsPayload>(MORPHO_VAULTS_SOURCE);
    if (!vaults?.vaults) return;
    const prev = await this.latest<MorphoMarketParamsSnapshot>(MORPHO_MARKET_PARAMS_SOURCE);
    const params: MorphoMarketParamsSnapshot['params'] = { ...prev?.params };

    const missing = new Map<number, Set<string>>();
    for (const v of vaults.vaults)
      for (const a of v.allocations ?? []) {
        if (!/^0x[0-9a-fA-F]{64}$/.test(a.marketId)) continue;
        if (!MORPHO_BLUE_ADDRESS[v.chainId] || !this.pools.has(v.chainId)) continue;
        if (params[morphoMarketKey(v.chainId, a.marketId)]) continue;
        (missing.get(v.chainId) ?? missing.set(v.chainId, new Set()).get(v.chainId)!).add(
          a.marketId.toLowerCase(),
        );
      }
    if (missing.size === 0 && prev) return;

    let added = 0;
    let failed = 0;
    for (const [chainId, idSet] of missing) {
      const ids = [...idSet];
      for (let i = 0; i < ids.length; i += BATCH) {
        const part = ids.slice(i, i + BATCH);
        const res = await this.pools
          .get(chainId)!
          .call(
            'any',
            (c) =>
              c.multicall({
                contracts: part.map((id) => ({
                  address: MORPHO_BLUE_ADDRESS[chainId]!,
                  abi: ABI,
                  functionName: 'idToMarketParams' as const,
                  args: [id as `0x${string}`],
                })),
                allowFailure: true,
              }),
            { maxAttempts: 4 },
          )
          .catch(() => null);
        part.forEach((id, j) => {
          const r = res?.[j];
          if (r?.status !== 'success') {
            failed++;
            return;
          }
          const [loan, collateral] = r.result as readonly [string, string, ...unknown[]];
          // An id Morpho Blue does not know returns all zeros: not a market, skip it.
          if (loan.toLowerCase() === ZERO) return;
          params[morphoMarketKey(chainId, id)] = {
            loan: loan.toLowerCase(),
            collateral: collateral.toLowerCase() === ZERO ? null : collateral.toLowerCase(),
          };
          added++;
        });
      }
    }
    if (added === 0 && prev) {
      if (failed) throw new Error(`market params: ${failed} reads failed, none added`);
      return;
    }
    await this.db.insert(apiSnapshots).values({
      source: MORPHO_MARKET_PARAMS_SOURCE,
      status: 200,
      payload: { params } satisfies MorphoMarketParamsSnapshot,
    });
    this.logger.info(
      { pipeline: this.name, added, failed, total: Object.keys(params).length },
      'market params stored',
    );
  }
}
