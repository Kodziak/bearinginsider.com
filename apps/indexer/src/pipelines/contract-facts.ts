import { chainConfig } from '@bearing/chains';
import {
  CONTRACT_FACTS_VERSION,
  EIP1822_PROXIABLE_SLOT,
  EIP1967_ADMIN_SLOT,
  EIP1967_BEACON_SLOT,
  EIP1967_IMPLEMENTATION_SLOT,
  INTERFACE_IDS,
  MORPHO_BLUE_ADDRESS,
  MORPHO_VAULTS_SOURCE,
  MORPHO_VAULT_CHAINS,
  REQUEST_SELECTORS,
  EMBER_VAULTS_SOURCE,
  PARETO_VAULTS_SOURCE,
  paretoSnapshotSchema,
  BLOCKHOUSE_BEDROCK,
  BLOCKHOUSE_ROYCO,
  blockhouseSlug,
  CONCRETE_VAULTS_SOURCE,
  LAGOON_VAULTS_SOURCE,
  lagoonSnapshotSchema,
  lagoonVaultSlug,
  concreteSnapshotSchema,
  type ConcreteSnapshot,
  type LagoonSnapshot,
  emberSnapshotSchema,
  emberVaultSlug,
  WILDCAT_MARKETS_SOURCE,
  wildcatSnapshotSchema,
  wildcatSlug,
  adminFactsSchema,
  answerToDecimal,
  capOracles,
  classifyAdmin,
  classifyErc4626,
  classifyErc7540,
  classifyMorphoOracle,
  classifyProxy,
  codeHasConstant,
  codeHasSelector,
  contractFactsSchema,
  controllersOf,
  diffContractFacts,
  FACTS_MAX_PRODUCTS,
  factsAreFresh,
  feedAgeSeconds,
  feedProvider,
  isZeroAddress,
  morphoVaultSlug,
  ONCHAIN_PRODUCTS,
  morphoVaultsSnapshotSchema,
  morphoSnapshotSchema,
  normalizeAddress,
  oracleFeeds,
  runFailed,
  sourcifyFromResponse,
  type AdminFacts,
  type ContractFacts,
  type EmberSnapshot,
  type ParetoSnapshot,
  type WildcatSnapshot,
  type FeedFacts,
  type MorphoOracleFacts,
  type MorphoSnapshot,
  type MorphoVaultsSnapshot,
  type ProductEventDraft,
  shortAddress,
  type SourcifyStatus,
  type TokenFacts,
  type VaultFacts,
} from '@bearing/core';
import { apiSnapshots, contractFacts, productEvents } from '@bearing/db';
import { registryContracts } from '@bearing/registry';
import { desc, eq, sql } from 'drizzle-orm';
import { parseAbi, type Abi, type PublicClient } from 'viem';
import type { Logger } from '../logger';
import type { RpcPool } from '../rpc/pool';
import { Pipeline, type PipelineDeps } from './base';

/**
 * Contract facts: verifiable things about contracts and oracles, each with the block it was read at.
 * Facts, not a rating. Schemas and classifiers live in @bearing/core contract-facts.ts.
 *
 * Kinds written (one row per chain_id + address):
 *  - vault / token : Midas tokens and vaults, Accountable shares and loan, Morpho vaults (from the
 *    latest `morpho:vaults` snapshot). Standards, proxy slots, owner, pause, Morpho V1 roles,
 *    Sourcify status.
 *  - admin         : every owner / proxy admin / guardian / curator found above (EOA, Safe m-of-n,
 *    timelock delay), followed one more hop through `owner()`.
 *  - morpho-oracle : oracle of every Morpho Blue market in the `morpho` snapshot or allocated to by
 *    a Morpho vault (market params read on-chain from Morpho Blue idToMarketParams).
 *  - feed          : Chainlink-style feeds behind those oracles, plus Midas feeds.
 */

/** Morpho Blue, from https://docs.morpho.org/developers/contracts/addresses.md (checked 2026-12-04). */
export const MORPHO_BLUE = MORPHO_BLUE_ADDRESS;

const EVERY_MS = 6 * 3_600_000;
/** Most oracles checked per run, busiest first (markets using them). */
export const ORACLE_CAP = 300;
const CALLS_PER_MULTICALL = 150;
/** Contracts processed at once (each does a few single RPC reads). The pool paces per endpoint. */
const CONCURRENCY = 3;
const SOURCIFY_BASE = 'https://sourcify.dev/server/v2/contract';
/** Sourcify is a free public API: at most about 3 requests a second, one at a time. */
const SOURCIFY_GAP_MS = 350;
/** A fully verified answer is reused for a week, everything else is re-asked each run. */
const SOURCIFY_REUSE_MS = 7 * 24 * 3_600_000;
const ADMIN_DEPTH = 2;
const REFERENCED_BY_CAP = 20;
const MARKET_IDS_CAP = 10;
const MARKET_ID = /^0x[0-9a-f]{64}$/;

const probeAbi = parseAbi([
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
  'function name() view returns (string)',
  'function asset() view returns (address)',
  'function convertToAssets(uint256) view returns (uint256)',
  'function owner() view returns (address)',
  'function pendingOwner() view returns (address)',
  'function paused() view returns (bool)',
  'function accessControl() view returns (address)',
  'function timelock() view returns (uint256)',
  'function guardian() view returns (address)',
  'function curator() view returns (address)',
  'function skimRecipient() view returns (address)',
  'function supportsInterface(bytes4) view returns (bool)',
  'function implementation() view returns (address)',
  'function getThreshold() view returns (uint256)',
  'function getOwners() view returns (address[])',
  'function VERSION() view returns (string)',
  'function getMinDelay() view returns (uint256)',
  'function BASE_FEED_1() view returns (address)',
  'function BASE_FEED_2() view returns (address)',
  'function QUOTE_FEED_1() view returns (address)',
  'function QUOTE_FEED_2() view returns (address)',
  'function BASE_VAULT() view returns (address)',
  'function QUOTE_VAULT() view returns (address)',
  'function BASE_VAULT_CONVERSION_SAMPLE() view returns (uint256)',
  'function QUOTE_VAULT_CONVERSION_SAMPLE() view returns (uint256)',
  'function SCALE_FACTOR() view returns (uint256)',
  'function price() view returns (uint256)',
  'function description() view returns (string)',
  'function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
  'function idToMarketParams(bytes32) view returns (address loanToken, address collateralToken, address oracle, address irm, uint256 lltv)',
]);

/* ------------------------------------------------------------------------------------------ */
/* Types                                                                                       */
/* ------------------------------------------------------------------------------------------ */

type Addr = `0x${string}`;
/** ok = the call returned; revert = the contract has no such function (or it reverted); unknown = the RPC failed. */
type Res = { s: 'ok'; v: unknown } | { s: 'revert' } | { s: 'unknown' };
interface Call {
  address: Addr;
  functionName: string;
  args?: readonly unknown[];
}

export interface FactsRow {
  chainId: number;
  address: string;
  kind: ContractFacts['kind'];
  productSlug: string | null;
  facts: ContractFacts;
  blockNumber: number;
  checkedAt: Date;
}

export interface Stats {
  /** Logical reads (one multicall chunk, one storage read, one Sourcify request...). */
  total: number;
  failed: number;
  /** RPC requests by kind, as issued to the pool (the pool may retry on another endpoint). */
  requests: Record<string, number>;
  sourcifyRequests: number;
}

export interface PreviousFacts {
  facts: ContractFacts;
  checkedAt: Date;
}

export interface CollectOptions {
  pools: Map<number, RpcPool>;
  logger: Logger;
  vaults: MorphoVaultsSnapshot | null;
  markets: MorphoSnapshot | null;
  /** Ember share tokens, from the newest ember:vaults row. */
  ember?: EmberSnapshot | null;
  /** Pareto AA tokens, from the newest pareto:vaults row. */
  pareto?: ParetoSnapshot | null;
  /** Wildcat markets (Ethereum), from the newest wildcat:markets row. */
  wildcat?: WildcatSnapshot | null;
  /** Concrete vaults (the vault is its own share token), from the newest concrete:vaults row. */
  concrete?: ConcreteSnapshot | null;
  /** Lagoon vaults (each is its own share token), from the newest lagoon:vaults row. */
  lagoon?: LagoonSnapshot | null;
  previous?: Map<string, PreviousFacts>;
  now?: Date;
  /** Narrow the run (dry runs). Unset = everything. */
  limits?: {
    chains?: number[];
    /** At most this many registry contracts per role. */
    registryPerRole?: number;
    morphoVaults?: number;
    oracles?: number;
  };
  sourcify?: boolean;
}

interface ContractTarget {
  chainId: number;
  address: Addr;
  kind: 'vault' | 'token';
  role: string;
  productSlug: string | null;
  morphoVersion: 'v1' | 'v2' | null;
}
interface FeedTarget {
  chainId: number;
  address: Addr;
  productSlug: string | null;
  registryRole: string | null;
}
interface OracleTarget {
  chainId: number;
  address: Addr;
  marketIds: Set<string>;
}

const nonZero = (w: string | undefined) => !!w && !/^0x0*$/.test(w);
const key = (chainId: number, address: string) => `${chainId}:${address.toLowerCase()}`;
const chunk = <T>(items: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );

const asAddr = (r: Res | undefined): string | null =>
  r?.s === 'ok' && typeof r.v === 'string' ? normalizeAddress(r.v) : null;
/** address[] results (Safe getOwners()); null when the read failed or any entry is not an address. */
const asAddrList = (r: Res | undefined): string[] | null => {
  if (r?.s !== 'ok' || !Array.isArray(r.v)) return null;
  const out = r.v.map((x) => (typeof x === 'string' ? normalizeAddress(x) : null));
  return out.every((x): x is string => x !== null) ? out : null;
};
const asBig = (r: Res | undefined): bigint | null =>
  r?.s === 'ok' && typeof r.v === 'bigint' ? r.v : null;
/** uint8 values (decimals) come back from viem as numbers, wider ints as bigint. */
const asInt = (r: Res | undefined): number | null =>
  r?.s === 'ok' && (typeof r.v === 'number' || typeof r.v === 'bigint') ? Number(r.v) : null;
const asBool = (r: Res | undefined): boolean | null =>
  r?.s === 'ok' && typeof r.v === 'boolean' ? r.v : null;
const asStr = (r: Res | undefined): string | null =>
  r?.s === 'ok' && typeof r.v === 'string' ? r.v : null;

/* ------------------------------------------------------------------------------------------ */
/* Targets                                                                                     */
/* ------------------------------------------------------------------------------------------ */

export function buildTargets(opts: CollectOptions) {
  const limits = opts.limits ?? {};
  const chainOk = (id: number) => !limits.chains || limits.chains.includes(id);
  const contracts = new Map<string, ContractTarget>();
  const feeds = new Map<string, FeedTarget>();
  const perRole = new Map<string, number>();

  for (const c of registryContracts()) {
    if (!chainOk(c.chainId) || !opts.pools.has(c.chainId)) continue;
    const n = perRole.get(c.role) ?? 0;
    if (limits.registryPerRole !== undefined && n >= limits.registryPerRole) continue;
    perRole.set(c.role, n + 1);
    const address = c.address as Addr;
    if (c.role === 'midas.feed') {
      feeds.set(key(c.chainId, address), {
        chainId: c.chainId,
        address,
        productSlug: c.productSlug,
        registryRole: c.role,
      });
    } else {
      contracts.set(key(c.chainId, address), {
        chainId: c.chainId,
        address,
        kind: c.role === 'midas.token' ? 'token' : 'vault',
        role: c.role,
        productSlug: c.productSlug,
        morphoVersion: null,
      });
    }
  }

  // Savings tokens read on-chain (packages/core onchain-vaults): who owns and upgrades the token.
  for (const p of ONCHAIN_PRODUCTS) {
    if (!chainOk(p.chainId) || !opts.pools.has(p.chainId)) continue;
    const address = p.address.toLowerCase() as Addr;
    contracts.set(key(p.chainId, address), {
      chainId: p.chainId,
      address,
      kind: p.price.kind === 'erc4626' ? 'vault' : 'token',
      role: `${p.provider}.shares`,
      productSlug: p.key,
      morphoVersion: null,
    });
  }

  // Ember: the share token is the vault contract on each EVM chain.
  for (const v of opts.ember?.vaults ?? [])
    for (const x of v.chains) {
      if (!chainOk(x.chainId) || !opts.pools.has(x.chainId)) continue;
      const address = x.address as Addr;
      contracts.set(key(x.chainId, address), {
        chainId: x.chainId,
        address,
        kind: 'vault',
        role: 'ember.shares',
        productSlug: emberVaultSlug(v.symbol),
        morphoVersion: null,
      });
    }

  // Pareto: the AA tranche token is the share a lender holds. The vault contract is not an
  // ERC-4626 vault, so only the token is checked here.
  for (const v of opts.pareto?.vaults ?? []) {
    if (!chainOk(v.chainId) || !opts.pools.has(v.chainId)) continue;
    const address = v.token as Addr;
    contracts.set(key(v.chainId, address), {
      chainId: v.chainId,
      address,
      kind: 'token',
      role: 'pareto.shares',
      productSlug: v.slug,
      morphoVersion: null,
    });
  }

  // Wildcat: each market is its own contract (Ethereum only: Plasma is not a chain we check).
  for (const m of opts.wildcat?.markets ?? []) {
    if (!chainOk(m.chainId) || !opts.pools.has(m.chainId)) continue;
    const address = m.address.toLowerCase() as Addr;
    contracts.set(key(m.chainId, address), {
      chainId: m.chainId,
      address,
      kind: 'vault',
      role: 'wildcat.market',
      productSlug: wildcatSlug(m.chainId, address),
      morphoVersion: null,
    });
  }

  // Concrete: the vault contract is the ERC-4626 share token on a chain we read.
  for (const v of opts.concrete?.vaults ?? []) {
    if (!chainOk(v.chainId) || !opts.pools.has(v.chainId)) continue;
    const address = v.address as Addr;
    contracts.set(key(v.chainId, address), {
      chainId: v.chainId,
      address,
      kind: 'token',
      role: 'concrete.vault',
      productSlug: v.slug,
      morphoVersion: null,
    });
  }

  // Lagoon: the ERC-7540 vault is its own share token, on a chain we read.
  for (const v of opts.lagoon?.vaults ?? []) {
    if (!chainOk(v.chainId) || !opts.pools.has(v.chainId)) continue;
    const address = v.address.toLowerCase() as Addr;
    contracts.set(key(v.chainId, address), {
      chainId: v.chainId,
      address,
      kind: 'token',
      role: 'lagoon.vault',
      productSlug: lagoonVaultSlug(v.chainId, v.address),
      morphoVersion: null,
    });
  }

  // Blockhouse: the Bedrock vault's share token (a Pareto AA tranche token) and the two Royco
  // tranche tokens. Fixed addresses (packages/core/src/blockhouse.ts), so no snapshot is needed.
  for (const [address, role, slug] of [
    [BLOCKHOUSE_BEDROCK.aa, 'blockhouse.shares', blockhouseSlug(BLOCKHOUSE_BEDROCK.key)],
    ...BLOCKHOUSE_ROYCO.tranches.map(
      (t) => [t.address, 'blockhouse.tranche', blockhouseSlug(t.key)] as const,
    ),
  ] as const) {
    const chainId = BLOCKHOUSE_ROYCO.chainId;
    if (!chainOk(chainId) || !opts.pools.has(chainId)) continue;
    const a = address.toLowerCase() as Addr;
    contracts.set(key(chainId, a), {
      chainId,
      address: a,
      kind: 'token',
      role,
      productSlug: slug,
      morphoVersion: null,
    });
  }

  const vaults = (opts.vaults?.vaults ?? [])
    .filter((v) => (MORPHO_VAULT_CHAINS as readonly number[]).includes(v.chainId))
    .filter((v) => chainOk(v.chainId) && opts.pools.has(v.chainId))
    .slice(0, limits.morphoVaults ?? Infinity);
  for (const v of vaults) {
    const address = v.address.toLowerCase() as Addr;
    contracts.set(key(v.chainId, address), {
      chainId: v.chainId,
      address,
      kind: 'vault',
      role: `morpho.${v.version}`,
      productSlug: morphoVaultSlug(v.chainId, address),
      morphoVersion: v.version,
    });
  }

  // Market id -> oracle from the markets snapshot (no RPC); ids only the vaults know are resolved on-chain.
  const marketOracle = new Map<string, Addr>();
  for (const m of opts.markets?.markets ?? []) {
    const id = m.config.market_id.toLowerCase();
    marketOracle.set(key(m.config.chain_id, id), m.config.oracle_address.toLowerCase() as Addr);
  }
  const unresolved = new Map<string, { chainId: number; marketId: string }>();
  const wanted = new Map<string, Set<string>>(); // oracle key -> market ids
  const addOracle = (chainId: number, oracle: string, marketId: string) => {
    if (isZeroAddress(oracle)) return;
    const k = key(chainId, oracle);
    (wanted.get(k) ?? wanted.set(k, new Set()).get(k)!).add(marketId);
  };
  for (const [k, oracle] of marketOracle) {
    const chainId = Number(k.split(':')[0]);
    if (chainOk(chainId) && opts.pools.has(chainId)) addOracle(chainId, oracle, k.split(':')[1]!);
  }
  for (const v of vaults) {
    for (const a of v.allocations) {
      const id = a.marketId.toLowerCase();
      if (!MARKET_ID.test(id)) continue;
      const known = marketOracle.get(key(v.chainId, id));
      if (known) addOracle(v.chainId, known, id);
      else unresolved.set(key(v.chainId, id), { chainId: v.chainId, marketId: id });
    }
  }
  return { contracts, feeds, wanted, unresolved };
}

/* ------------------------------------------------------------------------------------------ */
/* Collector                                                                                   */
/* ------------------------------------------------------------------------------------------ */

interface ChainCtx {
  chainId: number;
  block: number;
  /** Timestamp (unix seconds) of `block`. */
  timestamp: number;
}

class Collector {
  readonly stats: Stats = { total: 0, failed: 0, requests: {}, sourcifyRequests: 0 };
  private readonly log: Logger;
  private readonly checkedAt: Date;
  private sourcifyNext = 0;

  constructor(private readonly opts: CollectOptions) {
    this.log = opts.logger.child({ pipeline: 'contract-facts' });
    this.checkedAt = opts.now ?? new Date();
  }

  private bump(kind: string, failed: boolean) {
    this.stats.total += 1;
    if (failed) this.stats.failed += 1;
    this.stats.requests[kind] = (this.stats.requests[kind] ?? 0) + 1;
  }

  /** One RPC read through the pool. Failure -> undefined (counted), never a throw. */
  private async rpc<T>(
    chainId: number,
    kind: string,
    fn: (c: PublicClient) => Promise<T>,
  ): Promise<T | undefined> {
    try {
      const out = await this.opts.pools.get(chainId)!.call('any', fn, { maxAttempts: 4 });
      this.bump(kind, false);
      return out;
    } catch (err) {
      this.bump(kind, true);
      this.log.debug({ chainId, kind, err: String(err).slice(0, 160) }, 'read failed');
      return undefined;
    }
  }

  /** Multicall3 in chunks, pinned to the chain's block. A failed chunk marks its calls unknown. */
  private async multicall(ctx: ChainCtx, calls: Call[]): Promise<Res[]> {
    const out: Res[] = [];
    for (const part of chunk(calls, CALLS_PER_MULTICALL)) {
      const res = await this.rpc(ctx.chainId, 'multicall', (c) =>
        c.multicall({
          contracts: part.map((p) => ({ abi: probeAbi as Abi, ...p })),
          allowFailure: true,
          blockNumber: BigInt(ctx.block),
          batchSize: 1_000_000,
        }),
      );
      for (let i = 0; i < part.length; i++) {
        const r = res?.[i];
        out.push(
          !r
            ? { s: 'unknown' }
            : r.status === 'success'
              ? { s: 'ok', v: r.result }
              : { s: 'revert' },
        );
      }
    }
    return out;
  }

  /** Run a list of per-address probes; returns one map per address, null when its chunk failed. */
  private async probe(
    ctx: ChainCtx,
    addresses: Addr[],
    defs: { k: string; fn: string; args?: readonly unknown[] }[],
  ): Promise<(Map<string, Res> | null)[]> {
    const calls = addresses.flatMap((address) =>
      defs.map((d) => ({ address, functionName: d.fn, args: d.args })),
    );
    const res = await this.multicall(ctx, calls);
    return addresses.map((_, i) => {
      const slice = res.slice(i * defs.length, (i + 1) * defs.length);
      if (slice.some((r) => r.s === 'unknown')) return null;
      return new Map(slice.map((r, j) => [defs[j]!.k, r]));
    });
  }

  private async pooled<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
    const out = Array.from<R>({ length: items.length });
    let next = 0;
    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
        while (next < items.length) {
          const i = next++;
          out[i] = await fn(items[i]!);
        }
      }),
    );
    return out;
  }

  async chainContext(chainId: number): Promise<ChainCtx | null> {
    const head = await this.rpc(chainId, 'blockNumber', (c) => c.getBlockNumber());
    if (head === undefined) return null;
    // Read a few seconds behind head so a lagging endpoint still has the block.
    const back = Math.max(1, Math.ceil(10 / chainConfig(chainId).blockTimeSec));
    const block = Number(head) - back;
    const header = await this.rpc(chainId, 'getBlock', (c) =>
      c.getBlock({ blockNumber: BigInt(block) }),
    );
    if (!header) return null;
    return { chainId, block, timestamp: Number(header.timestamp) };
  }

  private row(
    ctx: ChainCtx,
    address: string,
    productSlug: string | null,
    facts: ContractFacts,
  ): FactsRow {
    // Validate before it reaches the DB: a schema break is a bug we want loud, not a bad row.
    const parsed = contractFactsSchema.parse(facts);
    return {
      chainId: ctx.chainId,
      address: address.toLowerCase(),
      kind: parsed.kind,
      productSlug,
      facts: parsed,
      blockNumber: ctx.block,
      checkedAt: this.checkedAt,
    };
  }

  /* ---------------------------------- vaults and tokens ---------------------------------- */

  async contracts(ctx: ChainCtx, targets: ContractTarget[]): Promise<FactsRow[]> {
    if (targets.length === 0) return [];
    const at = ctx.block;
    const defs = [
      ...(['decimals', 'symbol', 'name', 'asset', 'owner', 'pendingOwner', 'paused'] as const).map(
        (fn) => ({ k: fn, fn }),
      ),
      ...(['accessControl', 'timelock', 'guardian', 'curator', 'skimRecipient'] as const).map(
        (fn) => ({ k: fn, fn }),
      ),
      ...(
        [
          ['erc165', INTERFACE_IDS.erc165],
          ['operators', INTERFACE_IDS.erc7540Operators],
          ['asyncDeposit', INTERFACE_IDS.erc7540AsyncDeposit],
          ['asyncRedeem', INTERFACE_IDS.erc7540AsyncRedeem],
          ['erc7575', INTERFACE_IDS.erc7575],
        ] as const
      ).map(([k, id]) => ({ k, fn: 'supportsInterface', args: [id] as const })),
    ];
    const probes = await this.probe(
      ctx,
      targets.map((t) => t.address),
      defs,
    );

    // Phase 2, one multicall for all: convertToAssets(10^decimals) where asset() and decimals() answered.
    const convert = targets.map((t, i): Call | null => {
      const p = probes[i];
      const dec = p ? asInt(p.get('decimals')) : null;
      return p && dec !== null && asAddr(p.get('asset'))
        ? { address: t.address, functionName: 'convertToAssets', args: [10n ** BigInt(dec)] }
        : null;
    });
    const convertRes = await this.multicall(
      ctx,
      convert.filter((c): c is Call => c !== null),
    );
    let ci = 0;
    const converted = convert.map((c) => (c ? convertRes[ci++]! : null));

    const rows = await this.pooled(targets, async (t) => {
      const i = targets.indexOf(t);
      return this.contractRow(ctx, t, probes[i] ?? null, converted[i] ?? null, at);
    });
    return rows.filter((r): r is FactsRow => r !== null);
  }

  private async contractRow(
    ctx: ChainCtx,
    t: ContractTarget,
    p: Map<string, Res> | null,
    conv: Res | null,
    at: number,
  ): Promise<FactsRow | null> {
    const unknown: string[] = [];
    const evidence: Record<string, string> = {};
    const ev = (field: string, call: string) => (evidence[field] = `${call} @ block ${at}`);
    const blockNumber = BigInt(at);

    const code = await this.rpc(ctx.chainId, 'getCode', (c) =>
      c.getCode({ address: t.address, blockNumber }),
    );
    // No code answer or no probe answer: skip, keep the previous row instead of overwriting it with guesses.
    if (code === undefined || p === null) return null;
    const hasCode = !!code && code !== '0x';

    const [implSlot, beaconSlot] = await Promise.all([
      this.slot(ctx, t.address, EIP1967_IMPLEMENTATION_SLOT),
      this.slot(ctx, t.address, EIP1967_BEACON_SLOT),
    ]);
    const slotsOk = implSlot !== undefined && beaconSlot !== undefined;
    let adminSlot: string | null = null;
    if (slotsOk && (nonZero(implSlot) || nonZero(beaconSlot))) {
      const a = await this.slot(ctx, t.address, EIP1967_ADMIN_SLOT);
      if (a === undefined) unknown.push('proxy.admin');
      else adminSlot = a;
    }
    let eip1822Slot: string | null = null;
    if (slotsOk && codeHasConstant(code, EIP1822_PROXIABLE_SLOT)) {
      const w = await this.slot(ctx, t.address, EIP1822_PROXIABLE_SLOT);
      if (w === undefined) unknown.push('proxy.eip1822');
      else eip1822Slot = w;
    }
    let beaconImplementation: string | null = null;
    const beaconAddr = nonZero(beaconSlot) ? normalizeAddress(`0x${beaconSlot!.slice(-40)}`) : null;
    if (beaconAddr && !nonZero(implSlot)) {
      const r = (
        await this.multicall(ctx, [{ address: beaconAddr as Addr, functionName: 'implementation' }])
      )[0]!;
      beaconImplementation = asAddr(r);
      if (r.s === 'unknown') unknown.push('proxy.beaconImplementation');
    }
    const proxy = slotsOk
      ? classifyProxy({
          code,
          implementationSlot: implSlot!,
          beaconSlot: beaconSlot!,
          adminSlot,
          eip1822Slot,
          beaconImplementation,
        })
      : { pattern: 'unknown' as const, implementation: null, admin: null, beacon: null };
    if (!slotsOk) unknown.push('proxy');
    ev(
      'proxy',
      `eth_getStorageAt(${EIP1967_IMPLEMENTATION_SLOT.slice(0, 10)}…, ${EIP1967_BEACON_SLOT.slice(0, 10)}…, ${EIP1967_ADMIN_SLOT.slice(0, 10)}…)`,
    );

    // Request functions live in the implementation's bytecode when this is a proxy.
    let logicCode: string | null | undefined = code;
    if (proxy.implementation && proxy.pattern !== 'eip1167') {
      logicCode = await this.rpc(ctx.chainId, 'getCode', (c) =>
        c.getCode({ address: proxy.implementation as Addr, blockNumber }),
      );
      if (logicCode === undefined) unknown.push('standards.erc7540.requestInCode');
    }
    const inCode = (sel: string) =>
      logicCode === undefined ? null : codeHasSelector(logicCode, sel);

    const get = (k: string) => p.get(k);
    const decimals = asInt(get('decimals'));
    const erc4626 = classifyErc4626(asAddr(get('asset')), conv ? asBig(conv) : null);
    if (conv?.s === 'unknown') unknown.push('standards.erc4626');
    const erc7540 = classifyErc7540(
      {
        operators: asBool(get('operators')),
        asyncDeposit: asBool(get('asyncDeposit')),
        asyncRedeem: asBool(get('asyncRedeem')),
        erc7575: asBool(get('erc7575')),
        requestDepositInCode: inCode(REQUEST_SELECTORS.requestDeposit),
        requestRedeemInCode: inCode(REQUEST_SELECTORS.requestRedeem),
      },
      erc4626 !== null,
    );
    if (decimals !== null) ev('standards.erc20', 'decimals(), symbol(), name()');
    if (erc4626) ev('standards.erc4626', 'asset(), convertToAssets(10^decimals)');
    if (erc7540)
      ev(
        'standards.erc7540',
        'supportsInterface(0xe3bc4e65|0xce3bbe50|0x620ee8e4|0x2f0a18c5), bytecode selector scan',
      );

    const owner = asAddr(get('owner'));
    const pendingOwner = asAddr(get('pendingOwner'));
    const paused = asBool(get('paused'));
    const accessControl = asAddr(get('accessControl'));
    const timelock = asBig(get('timelock'));
    const guardian = asAddr(get('guardian'));
    const curator = asAddr(get('curator'));
    const skimRecipient = asAddr(get('skimRecipient'));
    if (owner) ev('owner', 'owner()');
    if (paused !== null) ev('paused', 'paused()');
    if (accessControl) ev('accessControl', 'accessControl()');
    if (t.morphoVersion) ev('morpho', 'timelock(), guardian(), curator(), skimRecipient()');

    const facts: VaultFacts | TokenFacts = {
      kind: t.kind,
      version: CONTRACT_FACTS_VERSION,
      role: t.role,
      hasCode,
      standards: {
        erc20:
          decimals !== null
            ? { decimals, symbol: asStr(get('symbol')), name: asStr(get('name')) }
            : null,
        erc4626,
        erc7540,
        erc165: asBool(get('erc165')),
      },
      proxy,
      owner,
      pendingOwner,
      accessControl,
      paused,
      morpho: t.morphoVersion
        ? {
            version: t.morphoVersion,
            timelockSeconds: timelock === null ? null : Number(timelock),
            guardian,
            curator,
            skimRecipient,
          }
        : null,
      sourcify: { contract: { match: 'unknown', verifiedAt: null }, implementation: null },
      controllers: controllersOf({
        owner,
        pendingOwner,
        proxyAdmin: proxy.admin,
        guardian,
        curator,
      }),
      unknown,
      evidence,
    };
    return this.row(ctx, t.address, t.productSlug, facts);
  }

  private slot(ctx: ChainCtx, address: Addr, slot: string) {
    return this.rpc(ctx.chainId, 'getStorageAt', (c) =>
      c.getStorageAt({ address, slot: slot as Addr, blockNumber: BigInt(ctx.block) }),
    ).then((w) => (w === undefined ? undefined : (w ?? '0x')));
  }

  /* ------------------------------------------ sourcify ------------------------------------------ */

  private async sourcify(chainId: number, address: string): Promise<SourcifyStatus> {
    const prev = this.opts.previous?.get(key(chainId, address));
    if (prev && (prev.facts.kind === 'vault' || prev.facts.kind === 'token')) {
      const s = prev.facts.sourcify.contract;
      if (
        s.match === 'full' &&
        this.checkedAt.getTime() - prev.checkedAt.getTime() < SOURCIFY_REUSE_MS
      ) {
        return s;
      }
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      const wait = this.sourcifyNext - Date.now();
      if (wait > 0) await Bun.sleep(wait);
      this.sourcifyNext = Date.now() + SOURCIFY_GAP_MS;
      this.stats.sourcifyRequests += 1;
      try {
        const res = await fetch(`${SOURCIFY_BASE}/${chainId}/${address}`, {
          signal: AbortSignal.timeout(15_000),
        });
        if (res.status === 429 && attempt === 0) {
          this.sourcifyNext = Date.now() + 3_000;
          continue;
        }
        const body =
          res.status === 200
            ? ((await res.json()) as { match?: string; verifiedAt?: string })
            : null;
        const status = sourcifyFromResponse(res.status, body);
        this.bump('sourcify', status.match === 'unknown');
        return status;
      } catch {
        this.bump('sourcify', true);
        return { match: 'unknown', verifiedAt: null };
      }
    }
    this.bump('sourcify', true);
    return { match: 'unknown', verifiedAt: null };
  }

  async addSourcify(rows: FactsRow[]): Promise<void> {
    for (const r of rows) {
      const f = r.facts;
      if (f.kind !== 'vault' && f.kind !== 'token') continue;
      f.sourcify.contract = await this.sourcify(r.chainId, r.address);
      if (f.sourcify.contract.match === 'unknown') f.unknown.push('sourcify.contract');
      const impl = f.proxy.implementation;
      if (impl && f.proxy.pattern !== 'unknown') {
        f.sourcify.implementation = await this.sourcify(r.chainId, impl);
        if (f.sourcify.implementation.match === 'unknown')
          f.unknown.push('sourcify.implementation');
      }
      f.evidence.sourcify = `GET ${SOURCIFY_BASE}/${r.chainId}/${r.address} (checked ${this.checkedAt.toISOString()})`;
    }
  }

  /* ------------------------------------------- oracles ------------------------------------------- */

  /** Market id -> oracle for ids the markets snapshot does not know, from Morpho Blue on-chain. */
  async resolveMarkets(
    ctx: ChainCtx,
    ids: string[],
  ): Promise<{ marketId: string; oracle: Addr }[]> {
    const blue = MORPHO_BLUE[ctx.chainId];
    if (!blue || ids.length === 0) return [];
    const res = await this.multicall(
      ctx,
      ids.map((id) => ({ address: blue, functionName: 'idToMarketParams', args: [id] })),
    );
    const out: { marketId: string; oracle: Addr }[] = [];
    res.forEach((r, i) => {
      if (r.s !== 'ok') return;
      const v = r.v as readonly unknown[] | { oracle?: string };
      const oracle = normalizeAddress(
        String(Array.isArray(v) ? v[2] : (v as { oracle?: string }).oracle),
      );
      if (oracle && !isZeroAddress(oracle)) out.push({ marketId: ids[i]!, oracle: oracle as Addr });
    });
    return out;
  }

  async oracles(
    ctx: ChainCtx,
    targets: OracleTarget[],
  ): Promise<{ rows: FactsRow[]; feeds: Addr[] }> {
    if (targets.length === 0) return { rows: [], feeds: [] };
    const at = ctx.block;
    const names = [
      'BASE_FEED_1',
      'BASE_FEED_2',
      'QUOTE_FEED_1',
      'QUOTE_FEED_2',
      'BASE_VAULT',
      'QUOTE_VAULT',
      'BASE_VAULT_CONVERSION_SAMPLE',
      'QUOTE_VAULT_CONVERSION_SAMPLE',
      'SCALE_FACTOR',
      'price',
    ] as const;
    const probes = await this.probe(
      ctx,
      targets.map((t) => t.address),
      names.map((fn) => ({ k: fn, fn })),
    );
    const rows: FactsRow[] = [];
    const feeds = new Set<Addr>();
    for (const [i, t] of targets.entries()) {
      const p = probes[i];
      if (!p) continue; // RPC failed: keep the previous row
      const g = (k: string) => p.get(k);
      const anyOk = [...p.values()].some((r) => r.s === 'ok');
      let hasCode = anyOk;
      if (!anyOk) {
        const code = await this.rpc(ctx.chainId, 'getCode', (c) =>
          c.getCode({ address: t.address, blockNumber: BigInt(at) }),
        );
        if (code === undefined) continue;
        hasCode = !!code && code !== '0x';
      }
      const reads = {
        baseFeed1: asAddr(g('BASE_FEED_1')),
        baseFeed2: asAddr(g('BASE_FEED_2')),
        quoteFeed1: asAddr(g('QUOTE_FEED_1')),
        quoteFeed2: asAddr(g('QUOTE_FEED_2')),
        baseVault: asAddr(g('BASE_VAULT')),
        quoteVault: asAddr(g('QUOTE_VAULT')),
        scaleFactor: asBig(g('SCALE_FACTOR')),
      };
      const cls = classifyMorphoOracle(reads);
      const list = cls.chainlinkOracleV2 ? oracleFeeds(reads) : [];
      for (const f of list) feeds.add(f as Addr);
      const price = asBig(g('price'));
      const facts: MorphoOracleFacts = {
        kind: 'morpho-oracle',
        version: CONTRACT_FACTS_VERSION,
        hasCode,
        chainlinkOracleV2: cls.chainlinkOracleV2,
        classification: cls.classification,
        usesVault: cls.usesVault,
        ...reads,
        scaleFactor: reads.scaleFactor === null ? null : reads.scaleFactor.toString(),
        baseVaultConversionSample: asBig(g('BASE_VAULT_CONVERSION_SAMPLE'))?.toString() ?? null,
        quoteVaultConversionSample: asBig(g('QUOTE_VAULT_CONVERSION_SAMPLE'))?.toString() ?? null,
        feeds: list,
        price: price === null ? null : price.toString(),
        marketIds: [...t.marketIds].toSorted().slice(0, MARKET_IDS_CAP),
        marketCount: t.marketIds.size,
        unknown: [],
        evidence: {
          classification: `BASE_FEED_1/2, QUOTE_FEED_1/2, BASE_VAULT, QUOTE_VAULT, SCALE_FACTOR @ block ${at}`,
          price: `price() @ block ${at}`,
          markets: `Morpho Blue idToMarketParams(id).oracle (${MORPHO_BLUE[ctx.chainId]})`,
        },
      };
      rows.push(this.row(ctx, t.address, null, facts));
    }
    return { rows, feeds: [...feeds] };
  }

  /* --------------------------------------------- feeds --------------------------------------------- */

  async feeds(ctx: ChainCtx, targets: FeedTarget[]): Promise<FactsRow[]> {
    if (targets.length === 0) return [];
    const at = ctx.block;
    const probes = await this.probe(
      ctx,
      targets.map((t) => t.address),
      [
        { k: 'description', fn: 'description' },
        { k: 'decimals', fn: 'decimals' },
        { k: 'latestRoundData', fn: 'latestRoundData' },
      ],
    );
    const rows: FactsRow[] = [];
    for (const [i, t] of targets.entries()) {
      const p = probes[i];
      if (!p) continue;
      let hasCode = [...p.values()].some((r) => r.s === 'ok');
      if (!hasCode) {
        const code = await this.rpc(ctx.chainId, 'getCode', (c) =>
          c.getCode({ address: t.address, blockNumber: BigInt(at) }),
        );
        if (code === undefined) continue;
        hasCode = !!code && code !== '0x';
      }
      const decimals = asInt(p.get('decimals'));
      const round = p.get('latestRoundData');
      const tuple = round?.s === 'ok' ? (round.v as readonly bigint[]) : null;
      const answer = tuple ? (tuple[1] ?? null) : null;
      const updatedAt = tuple && tuple[3] !== undefined ? Number(tuple[3]) : null;
      const facts: FeedFacts = {
        kind: 'feed',
        version: CONTRACT_FACTS_VERSION,
        hasCode,
        description: asStr(p.get('description')),
        decimals,
        roundId: tuple ? String(tuple[0]) : null,
        answer: answer === null ? null : answer.toString(),
        answerDecimal: answerToDecimal(answer, decimals),
        updatedAt,
        ageSeconds: feedAgeSeconds(updatedAt, ctx.timestamp),
        provider: feedProvider(t.registryRole),
        unknown: [],
        evidence: {
          answer: `latestRoundData() @ block ${at}`,
          ageSeconds: `block ${at} timestamp ${ctx.timestamp} minus updatedAt; heartbeat is not on-chain, so no staleness verdict`,
        },
      };
      rows.push(this.row(ctx, t.address, t.productSlug, facts));
    }
    return rows;
  }

  /* --------------------------------------------- admins --------------------------------------------- */

  async admins(
    ctx: ChainCtx,
    refs: Map<string, { chainId: number; address: string; relation: string }[]>,
    skip: Set<string>,
  ): Promise<FactsRow[]> {
    const rows = new Map<string, FactsRow>();
    let frontier = [...refs.keys()].filter((a) => !skip.has(key(ctx.chainId, a)));
    for (let depth = 0; depth <= ADMIN_DEPTH && frontier.length > 0; depth++) {
      const next: string[] = [];
      const codes = await this.pooled(frontier, (a) =>
        this.rpc(ctx.chainId, 'getCode', (c) =>
          c.getCode({ address: a as Addr, blockNumber: BigInt(ctx.block) }),
        ),
      );
      const withCode = frontier.filter((_, i) => !!codes[i] && codes[i] !== '0x');
      const probes = await this.probe(ctx, withCode as Addr[], [
        { k: 'getThreshold', fn: 'getThreshold' },
        { k: 'getOwners', fn: 'getOwners' },
        { k: 'VERSION', fn: 'VERSION' },
        { k: 'getMinDelay', fn: 'getMinDelay' },
        { k: 'owner', fn: 'owner' },
      ]);
      for (const [i, a] of frontier.entries()) {
        const code = codes[i];
        if (code === undefined) continue; // getCode failed: keep the previous row
        const pi = withCode.indexOf(a);
        const p = pi >= 0 ? probes[pi] : null;
        if (pi >= 0 && !p) continue;
        const owners = p?.get('getOwners');
        const cls = classifyAdmin({
          code,
          safeThreshold: p ? asBig(p.get('getThreshold')) : null,
          safeOwnerCount: owners?.s === 'ok' && Array.isArray(owners.v) ? owners.v.length : null,
          safeOwners: asAddrList(owners),
          safeVersion: p ? asStr(p.get('VERSION')) : null,
          minDelay: p ? asBig(p.get('getMinDelay')) : null,
          owner: p ? asAddr(p.get('owner')) : null,
        });
        const referencedBy = (refs.get(a) ?? []).slice(0, REFERENCED_BY_CAP);
        const facts: AdminFacts = adminFactsSchema.parse({
          kind: 'admin',
          version: CONTRACT_FACTS_VERSION,
          ...cls,
          referencedBy,
          unknown: [],
          evidence: {
            type: `eth_getCode; getThreshold()/getOwners() for a Safe, getMinDelay() for a timelock, owner() @ block ${ctx.block}`,
          },
        });
        rows.set(a, this.row(ctx, a, null, facts));
        const owner = cls.owner;
        if (
          owner &&
          !isZeroAddress(owner) &&
          !refs.has(owner) &&
          !skip.has(key(ctx.chainId, owner))
        ) {
          refs.set(owner, [{ chainId: ctx.chainId, address: a, relation: `owner of ${cls.type}` }]);
          next.push(owner);
        }
      }
      frontier = next;
    }
    return [...rows.values()];
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Orchestration                                                                               */
/* ------------------------------------------------------------------------------------------ */

export async function collectContractFacts(
  opts: CollectOptions,
): Promise<{ rows: FactsRow[]; stats: Stats; summary: Record<string, unknown> }> {
  const log = opts.logger.child({ pipeline: 'contract-facts' });
  const c = new Collector(opts);
  const targets = buildTargets(opts);
  const rows: FactsRow[] = [];
  const allKeys = new Set<string>();
  const summary: Record<string, unknown> = {};
  let oracleCandidates = 0;
  let oracleDropped = 0;
  const chainIds = [...opts.pools.keys()].filter(
    (id) => !opts.limits?.chains || opts.limits.chains.includes(id),
  );

  for (const chainId of chainIds) {
    const ctx = await c.chainContext(chainId);
    if (!ctx) {
      log.warn({ chainId }, 'no block, chain skipped');
      continue;
    }
    const chainContracts = [...targets.contracts.values()].filter((t) => t.chainId === chainId);
    const contractRows = await c.contracts(ctx, chainContracts);

    // Oracles: snapshot markets plus vault-allocated markets resolved on-chain.
    const resolved = await c.resolveMarkets(
      ctx,
      [...targets.unresolved.values()].filter((u) => u.chainId === chainId).map((u) => u.marketId),
    );
    const wanted = new Map<string, Set<string>>();
    for (const [k, ids] of targets.wanted)
      if (k.startsWith(`${chainId}:`)) wanted.set(k, new Set(ids));
    for (const r of resolved) {
      const k = key(chainId, r.oracle);
      (wanted.get(k) ?? wanted.set(k, new Set()).get(k)!).add(r.marketId);
    }
    const candidates: OracleTarget[] = [...wanted].map(([k, ids]) => ({
      chainId,
      address: k.split(':')[1] as Addr,
      marketIds: ids,
    }));
    oracleCandidates += candidates.length;
    const { kept, dropped } = capOracles(
      candidates.map((o) => Object.assign(o, { markets: o.marketIds.size })),
      opts.limits?.oracles ?? ORACLE_CAP,
    );
    oracleDropped += dropped;
    const oracle = await c.oracles(ctx, kept);

    const feedTargets = new Map<string, FeedTarget>();
    for (const f of targets.feeds.values())
      if (f.chainId === chainId) feedTargets.set(key(chainId, f.address), f);
    for (const f of oracle.feeds) {
      const k = key(chainId, f);
      if (!feedTargets.has(k))
        feedTargets.set(k, { chainId, address: f, productSlug: null, registryRole: null });
    }
    const feedRows = await c.feeds(ctx, [...feedTargets.values()]);

    const refs = new Map<string, { chainId: number; address: string; relation: string }[]>();
    for (const r of contractRows) {
      if (r.facts.kind !== 'vault' && r.facts.kind !== 'token') continue;
      for (const ctl of r.facts.controllers) {
        (refs.get(ctl.address) ?? refs.set(ctl.address, []).get(ctl.address)!).push({
          chainId,
          address: r.address,
          relation: ctl.relation,
        });
      }
    }
    for (const r of [...contractRows, ...oracle.rows, ...feedRows])
      allKeys.add(key(r.chainId, r.address));
    const adminRows = await c.admins(ctx, refs, new Set([...allKeys, ...targets.contracts.keys()]));
    rows.push(...contractRows, ...oracle.rows, ...feedRows, ...adminRows);
    summary[chainConfig(chainId).slug] = {
      block: ctx.block,
      contracts: contractRows.length,
      oracles: oracle.rows.length,
      feeds: feedRows.length,
      admins: adminRows.length,
    };
  }

  if (opts.sourcify !== false) await c.addSourcify(rows);
  summary.oracleCandidates = oracleCandidates;
  summary.oracleDropped = oracleDropped;
  summary.oracleCap = opts.limits?.oracles ?? ORACLE_CAP;
  return { rows, stats: c.stats, summary };
}

/* ------------------------------------------------------------------------------------------ */
/* Pipeline                                                                                    */
/* ------------------------------------------------------------------------------------------ */

async function latestPayload(deps: PipelineDeps, source: string): Promise<unknown | null> {
  const [row] = await deps.db
    .select({ payload: apiSnapshots.payload })
    .from(apiSnapshots)
    .where(eq(apiSnapshots.source, source))
    .orderBy(desc(apiSnapshots.fetchedAt))
    .limit(1);
  return row?.payload ?? null;
}

export function parseSnapshots(vaults: unknown, markets: unknown) {
  const v = vaults ? morphoVaultsSnapshotSchema.safeParse(vaults) : null;
  const m = markets ? morphoSnapshotSchema.safeParse(markets) : null;
  return { vaults: v?.success ? v.data : null, markets: m?.success ? m.data : null };
}

/**
 * Change events for a check: each new row against the row it is about to replace. Rows with no
 * previous row (first sight of a contract) give nothing. Admin rows carry no product of their own,
 * so their changes go to the products that reference them (looked up in the new rows first, then
 * the previous ones).
 */
export function factsChangeEvents(
  rows: FactsRow[],
  previous: Map<string, PreviousFacts>,
  previousSlugs: Map<string, string | null> = new Map(),
): ProductEventDraft[] {
  const slugOf = new Map<string, string>();
  for (const r of rows) if (r.productSlug) slugOf.set(key(r.chainId, r.address), r.productSlug);
  for (const [k, slug] of previousSlugs) if (slug && !slugOf.has(k)) slugOf.set(k, slug);
  const slugsOf = (chainId: number, address: string) => {
    const slug = slugOf.get(key(chainId, address));
    return slug ? [slug] : [];
  };
  return rows.flatMap((r) => {
    const before = previous.get(key(r.chainId, r.address));
    if (!before) return [];
    const who = {
      chainId: r.chainId,
      address: r.address.toLowerCase(),
      blockNumber: r.blockNumber,
      productSlug: r.productSlug ?? slugOf.get(key(r.chainId, r.address)) ?? null,
    };
    const events = diffContractFacts(
      before,
      { facts: r.facts, checkedAt: r.checkedAt },
      who,
      slugsOf,
    );
    const signers = safeSignerEvents(before, r, who.address, slugsOf);
    if (!signers) return events;
    // With both owner lists known, a count-only change is told by the signer events instead.
    const thresholdMoved =
      before.facts.kind === 'admin' &&
      r.facts.kind === 'admin' &&
      before.facts.safe?.threshold !== r.facts.safe?.threshold;
    return [...events.filter((e) => e.kind !== 'safe-change' || thresholdMoved), ...signers];
  });
}

/**
 * Signer added / removed events for a Safe whose previous and new rows both carry an owner list.
 * Returns null when either row has none (old rows: first observation of the list, no events) so
 * the caller keeps the plain threshold / count diff. Dedupe keys carry the previous checkedAt and
 * the signer, so a re-run writes the same keys.
 */
function safeSignerEvents(
  before: PreviousFacts,
  r: FactsRow,
  address: string,
  slugsOf: (chainId: number, address: string) => string[],
): ProductEventDraft[] | null {
  const a = before.facts;
  const b = r.facts;
  if (a.kind !== 'admin' || b.kind !== 'admin') return null;
  if (!a.hasCode || !b.hasCode || !a.safe?.owners || !b.safe?.owners) return null;
  if (a.unknown.includes('safe') || b.unknown.includes('safe')) return null;
  const was = new Set(a.safe.owners);
  const now = new Set(b.safe.owners);
  const slugs = [...new Set(b.referencedBy.flatMap((x) => slugsOf(x.chainId, x.address)))].slice(
    0,
    FACTS_MAX_PRODUCTS,
  );
  const out: ProductEventDraft[] = [];
  const prevMs = before.checkedAt.getTime();
  const from = { threshold: a.safe.threshold, ownerCount: a.safe.ownerCount };
  const to = { threshold: b.safe.threshold, ownerCount: b.safe.ownerCount };
  const push = (signer: string, change: 'added' | 'removed') => {
    const title =
      change === 'added'
        ? `Signer ${shortAddress(signer)} added to the ${b.safe!.threshold}-of-${b.safe!.ownerCount} Safe at ${shortAddress(address)}`
        : `Signer ${shortAddress(signer)} removed from the ${b.safe!.threshold}-of-${b.safe!.ownerCount} Safe at ${shortAddress(address)}`;
    for (const slug of slugs)
      out.push({
        dedupeKey: `safe-change:facts:signer-${change}:${r.chainId}:${address}:${signer}:${slug}:${prevMs}`,
        category: 'change',
        kind: 'safe-change',
        productSlug: slug,
        chainId: r.chainId,
        address,
        at: r.checkedAt,
        blockNumber: r.blockNumber,
        txHash: null,
        source: 'contract-facts',
        title,
        details: {
          safe: address,
          from,
          to,
          signer,
          signerChange: change,
          observedBetween: [before.checkedAt.toISOString(), r.checkedAt.toISOString()],
        },
      });
  };
  for (const o of b.safe.owners) if (!was.has(o)) push(o, 'added');
  for (const o of a.safe.owners) if (!now.has(o)) push(o, 'removed');
  return out;
}

/** Every 6 hours (decided from contract_facts.checked_at, not pipeline_state). */
export class ContractFactsPipeline extends Pipeline {
  readonly name = 'contract-facts';
  /** How often we look at the table; the run itself happens only when facts are 6 h old. */
  readonly intervalMs = 15 * 60_000;
  private readonly pools: Map<number, RpcPool>;

  /** `pools`: one RpcPool per chain (rpcPool(id, logger)); extra chains are ignored. */
  constructor(deps: PipelineDeps, pools: RpcPool[]) {
    super(deps);
    this.pools = new Map(pools.map((p) => [p.chainId, p]));
  }

  async poll(): Promise<void> {
    const [last] = await this.db
      .select({ at: sql<Date | null>`max(${contractFacts.checkedAt})` })
      .from(contractFacts);
    const lastAt = last?.at ? new Date(last.at) : null;
    if (factsAreFresh(lastAt, new Date(), EVERY_MS)) return;

    const snaps = parseSnapshots(
      await latestPayload(this.deps, MORPHO_VAULTS_SOURCE),
      await latestPayload(this.deps, 'morpho'),
    );
    if (!snaps.vaults)
      this.logger.warn({ pipeline: this.name }, 'no morpho:vaults snapshot, Morpho vaults skipped');
    const ember = emberSnapshotSchema.safeParse(
      await latestPayload(this.deps, EMBER_VAULTS_SOURCE),
    );
    const pareto = paretoSnapshotSchema.safeParse(
      await latestPayload(this.deps, PARETO_VAULTS_SOURCE),
    );
    const wildcat = wildcatSnapshotSchema.safeParse(
      await latestPayload(this.deps, WILDCAT_MARKETS_SOURCE),
    );
    const concrete = concreteSnapshotSchema.safeParse(
      await latestPayload(this.deps, CONCRETE_VAULTS_SOURCE),
    );
    const lagoon = lagoonSnapshotSchema.safeParse(
      await latestPayload(this.deps, LAGOON_VAULTS_SOURCE),
    );
    const previousRows = await this.db.select().from(contractFacts);
    const previous = new Map<string, PreviousFacts>();
    const previousSlugs = new Map<string, string | null>();
    for (const r of previousRows) {
      previousSlugs.set(key(r.chainId, r.address), r.productSlug);
      const parsed = contractFactsSchema.safeParse(r.facts);
      if (parsed.success)
        previous.set(key(r.chainId, r.address), { facts: parsed.data, checkedAt: r.checkedAt });
    }

    const startedAt = performance.now();
    const { rows, stats, summary } = await collectContractFacts({
      pools: this.pools,
      logger: this.logger,
      vaults: snaps.vaults,
      markets: snaps.markets,
      ember: ember.success ? ember.data : null,
      pareto: pareto.success ? pareto.data : null,
      wildcat: wildcat.success ? wildcat.data : null,
      concrete: concrete.success ? concrete.data : null,
      lagoon: lagoon.success ? lagoon.data : null,
      previous,
    });
    // Events first: the old rows are what they are diffed against, and the dedupe key carries the old
    // row's checked_at, so a crash between this insert and the overwrite below repeats nothing.
    const changes = factsChangeEvents(rows, previous, previousSlugs);
    let inserted = 0;
    for (const part of chunk(changes, 200)) {
      const res = await this.db
        .insert(productEvents)
        .values(part)
        .onConflictDoNothing({ target: productEvents.dedupeKey })
        .returning({ id: productEvents.id });
      inserted += res.length;
    }
    if (changes.length > 0)
      this.logger.info(
        { pipeline: this.name, changes: changes.length, inserted },
        'contract changes recorded',
      );
    for (const part of chunk(rows, 100)) {
      await this.db
        .insert(contractFacts)
        .values(part)
        .onConflictDoUpdate({
          target: [contractFacts.chainId, contractFacts.address],
          set: {
            kind: sql`excluded.kind`,
            productSlug: sql`excluded.product_slug`,
            facts: sql`excluded.facts`,
            blockNumber: sql`excluded.block_number`,
            checkedAt: sql`excluded.checked_at`,
          },
        });
    }
    this.logger.info(
      {
        pipeline: this.name,
        rows: rows.length,
        reads: stats.total,
        failedReads: stats.failed,
        requests: stats.requests,
        sourcifyRequests: stats.sourcifyRequests,
        seconds: Math.round(performance.now() - startedAt) / 1000,
        ...summary,
      },
      'contract facts stored',
    );
    // Rows are written first (good facts are never lost); then a mostly failed run is reported as failed.
    if (runFailed(stats.total, stats.failed)) {
      throw new Error(`contract-facts: ${stats.failed}/${stats.total} reads failed`);
    }
  }
}

/**
 * Dry run: same checks, no database. `bun apps/indexer/src/cli.ts contract-facts:dry` would call this.
 * Pass snapshots read from a file or the database; `limits` keeps it to a handful of contracts.
 */
export async function dryRunContractFacts(opts: CollectOptions) {
  return collectContractFacts(opts);
}
