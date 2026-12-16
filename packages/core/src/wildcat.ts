import { z } from 'zod';

/**
 * Wildcat (wildcat.finance): undercollateralised, fixed-rate credit markets. A registered
 * borrower deploys a market for one asset; lenders deposit and hold a rebasing market token; the
 * borrower may draw everything above the market's reserve ratio. Written by the indexer pipeline
 * `wildcat-markets` into api_snapshots (source WILDCAT_MARKETS_SOURCE).
 *
 * Source: contract reads only, at one block per chain. The ArchController lists every registered
 * market (`getRegisteredMarkets`); each market answers for itself. No subgraph, no app and no
 * Wildcat server is called: Wildcat's Terms of Use (22 Oct 2026, 8.2) bar automated access to its
 * Products or Protocol without written consent. We have no such consent and read public chain
 * state only. Prices for the non-dollar assets are Chainlink feeds on Ethereum, read in the same run.
 *
 * What the figures mean:
 * - `supply` is `totalSupply()`: market tokens outstanding, the debt the borrower owes lenders.
 *   Lenders who asked to withdraw and are still queued are inside it. This is the size we state.
 * - `held` is `totalAssets()`: what the market actually holds. Part of it is already set aside for
 *   lenders who withdrew (`unclaimed`) and part is protocol fees; the rest is the reserve. It is
 *   a different quantity from `supply`, never added to it. Aggregators that count `held` as TVL
 *   show a fraction of the supply (the largest market holds about 3% of what it owes).
 * - `apr` is `annualInterestBips`: the rate the borrower set, simple, per year. The borrower can
 *   change it. It is not a return anyone realised. The market compounds it at every state update,
 *   so what a lender earns lies between the APR and its per-second compounding; `scaleFactor`
 *   is the share price (a lender's balance is scaled balance x scaleFactor) and its measured
 *   change over time is the realised figure.
 * - The protocol fee is paid by the borrower on top of the APR and does not reduce what lenders
 *   earn (docs, Protocol Usage Fees). Once the market has been delinquent longer than its grace
 *   period, a penalty APR (`delinquencyFee`) is added to the interest that accrues to lenders
 *   (docs, Delinquency), so a long delinquency raises the scale factor.
 */

export const WILDCAT_MARKETS_SOURCE = 'wildcat:markets';
export const WILDCAT_DOCS = 'https://docs.wildcat.finance';
export const WILDCAT_APP = 'https://app.wildcat.finance';
export const PLASMA_CHAIN_ID = 9745;
const YEAR_SECONDS = 365 * 86_400;
/** Listed from this size of lender supply, as the other providers' floors. */
export const WILDCAT_FLOOR_USD = 100_000;
/** Closed to deposits when less than this share of the cap is left. */
export const WILDCAT_FULL_SHARE = 0.99;
/** An address with no history, asked of each pull provider: does it get a credential? */
export const WILDCAT_PROBE_ADDRESS = '0x000000000000000000000000000000000000beef';
/** History kept per market: one reading per UTC day, this many days. */
export const WILDCAT_HISTORY_DAYS = 120;

/** Contracts per chain. Addresses from docs.wildcat.finance (contract deployments), checked on chain. */
export const WILDCAT_CHAINS = {
  1: {
    name: 'Ethereum',
    archController: '0xfEB516d9D946dD487A9346F6fee11f40C6945eE4',
    hooksFactory: '0xdd7dd3b5076cf89440d05585ff56d246386207be',
    /** ArchController deployment block, 2023-11-30. The search for a market's creation starts here. */
    archControllerBlock: 18_686_645,
  },
  [PLASMA_CHAIN_ID]: {
    name: 'Plasma',
    archController: '0xdb2e0DE97d6d96aa56754635704a4273E0F348ae',
    hooksFactory: '0xB46bae25AC6D23148531ed1853a8881FD842E517',
    archControllerBlock: 1_989_721,
  },
} as const satisfies Record<
  number,
  { name: string; archController: string; hooksFactory: string; archControllerBlock: number }
>;
export const WILDCAT_CHAIN_IDS = Object.keys(WILDCAT_CHAINS).map(Number);

/** Chainlink USD feeds on Ethereum, `description()` checked 2026-12-16. */
export const WILDCAT_PRICE_FEEDS = {
  ETH: '0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419',
  BTC: '0xF4030086522a5bEEa4988F8cA5B36dbC97BeE88c',
  EUR: '0xb49f677943BC038e9857d61E7d053CaA2C1734C1',
  SOL: '0x4ffC43a60e009B551865A93d232E33Fce9f01507',
  USDE: '0xa569d910839Ae8865Da8F8e70FfFb0cBA869F961',
} as const;
export type WildcatPriceKey = keyof typeof WILDCAT_PRICE_FEEDS | 'USD';

/**
 * How an asset is priced: dollar stablecoins at $1 (as Atoma and Ember count them), wrapped coins
 * by the feed of the coin they wrap, USDe by its own feed. An asset not listed has no price and its
 * markets cannot be sized in dollars.
 */
export const WILDCAT_ASSET_PRICE: Record<string, WildcatPriceKey> = {
  USDC: 'USD',
  USDT: 'USD',
  USDT0: 'USD',
  'USD₮0': 'USD',
  USDE: 'USDE',
  WETH: 'ETH',
  CBBTC: 'BTC',
  WBTC: 'BTC',
  EURC: 'EUR',
  SOL: 'SOL',
};
export const wildcatPriceKey = (symbol: string): WildcatPriceKey | null =>
  WILDCAT_ASSET_PRICE[symbol.toUpperCase()] ?? null;

/** Market page slug: chain and address, so it never collides and can be read back. */
export const wildcatSlug = (chainId: number, address: string) =>
  `wildcat-${chainId}-${address.toLowerCase()}`;
export const parseWildcatSlug = (slug: string): { chainId: number; address: string } | null => {
  const m = /^wildcat-(\d+)-(0x[0-9a-f]{40})$/.exec(slug);
  return m ? { chainId: Number(m[1]), address: m[2]! } : null;
};

// --- raw reads -----------------------------------------------------------------------------

const big = z.union([z.string(), z.number()]).transform((v) => BigInt(v));

/** `currentState()` of a V2 market. Integers as decimal strings so a read can be saved as JSON. */
export const wildcatStateRawSchema = z.object({
  isClosed: z.boolean(),
  maxTotalSupply: big,
  accruedProtocolFees: big,
  normalizedUnclaimedWithdrawals: big,
  scaledTotalSupply: big,
  scaledPendingWithdrawals: big,
  pendingWithdrawalExpiry: z.number(),
  isDelinquent: z.boolean(),
  timeDelinquent: z.number(),
  protocolFeeBips: z.number(),
  annualInterestBips: z.number(),
  reserveRatioBips: z.number(),
  scaleFactor: big,
  lastInterestAccruedTimestamp: z.number(),
});

export const wildcatHooksRawSchema = z.object({
  address: z.string(),
  /** The borrower's name for the policy (`name()` of the hooks instance). */
  name: z.string().nullable(),
  /** `version()` of the hooks instance: the template. */
  template: z.string().nullable(),
  /**
   * The hooks instance's role providers: `pull` are contracts that issue a credential on request,
   * `push` are accounts that grant them (the borrower). `anyone`: a pull provider answered with a
   * current credential for an address that never used Wildcat (WILDCAT_PROBE_ADDRESS); null when
   * the hooks need no credential or the providers could not be asked.
   */
  providers: z
    .object({ pull: z.number(), push: z.number(), anyone: z.boolean().nullable() })
    .nullable(),
  /** `getHookedMarket(market)`, read for the two templates in use; null for any other. */
  hooked: z
    .object({
      depositRequiresAccess: z.boolean(),
      withdrawalRequiresAccess: z.boolean().nullable(),
      minimumDeposit: big,
      fixedTermEndTime: z.number().nullable(),
      transfersDisabled: z.boolean(),
    })
    .nullable(),
});

export const wildcatRawSchema = z.object({
  chainId: z.number(),
  address: z.string(),
  name: z.string(),
  symbol: z.string(),
  version: z.string(),
  borrower: z.string(),
  asset: z.object({ address: z.string(), symbol: z.string(), decimals: z.number() }),
  totalSupply: big,
  totalAssets: big,
  state: wildcatStateRawSchema,
  withdrawalBatchDuration: z.number(),
  delinquencyGracePeriod: z.number(),
  delinquencyFeeBips: z.number(),
  hooks: wildcatHooksRawSchema.nullable(),
});
export type WildcatRaw = z.input<typeof wildcatRawSchema>;
type WildcatRawParsed = z.output<typeof wildcatRawSchema>;

// --- snapshot ------------------------------------------------------------------------------

const day = z.tuple([z.number(), z.number()]);
const iso = z.string().nullable();

export const wildcatMarketSchema = z.object({
  chainId: z.number(),
  /** Lowercase. The market token is the market contract. */
  address: z.string(),
  name: z.string(),
  symbol: z.string(),
  /** Lowercase; the registered borrower that deployed the market. */
  borrower: z.string(),
  asset: z.object({ address: z.string(), symbol: z.string(), decimals: z.number() }),
  /** Asset units. `supply` is owed to lenders; `held` is what the market holds. See the file head. */
  supply: z.number(),
  held: z.number(),
  /** Inside `held`: set aside for lenders who withdrew, and accrued protocol fees. */
  unclaimed: z.number(),
  protocolFees: z.number(),
  /** Inside `supply`: queued withdrawals not yet funded, at today's scale factor. */
  pendingWithdrawals: z.number(),
  pendingExpiry: iso,
  /** Asset units; 0 = no deposits accepted. */
  capacity: z.number(),
  /** Ratios. `apr` is the borrower's rate; `protocolFee` and `delinquencyFee` are also yearly rates
   * (the first a share of the APR, the second a rate added after the grace period). */
  apr: z.number(),
  reserveRatio: z.number(),
  protocolFee: z.number(),
  delinquencyFee: z.number(),
  graceSeconds: z.number(),
  withdrawalCycleSeconds: z.number(),
  /** Share price in asset units per scaled token, from the contract's own ray. */
  scaleFactor: z.number(),
  isClosed: z.boolean(),
  isDelinquent: z.boolean(),
  /** Seconds on the grace tracker. It counts up while delinquent and down after a cure. */
  graceTracker: z.number(),
  /** Start of the current stretch of delinquency; null when not delinquent or not found. */
  delinquentSince: iso,
  delinquentSinceBlock: z.number().nullable(),
  /** Last interest accrual written to the market. */
  lastAccrual: z.string(),
  access: z.object({
    /** Policy name the borrower gave the hooks instance, and the template it runs. */
    policy: z.string().nullable(),
    template: z.enum(['open-term', 'fixed-term', 'other']),
    /**
     * 'open': any address not sanctioned can deposit (the hooks need no credential, or a pull
     * provider issues one to anyone); 'credential': deposits need a credential the borrower or a
     * provider grants; null: the hooks were not read.
     */
    mode: z.enum(['open', 'credential']).nullable(),
    depositRequiresAccess: z.boolean().nullable(),
    pullProviders: z.number().nullable(),
    pushProviders: z.number().nullable(),
    withdrawalRequiresAccess: z.boolean().nullable(),
    minimumDeposit: z.number().nullable(),
    /** Fixed-term markets take no withdrawal request before this day. */
    fixedTermEnd: iso,
    transfersDisabled: z.boolean().nullable(),
  }),
  createdAt: iso,
  createdBlock: z.number().nullable(),
  supplyUsd: z.number().nullable(),
  heldUsd: z.number().nullable(),
  /** [reading time ms, scaleFactor], the last reading of each UTC day, oldest first. */
  history: z.array(day),
});
export type WildcatMarket = z.infer<typeof wildcatMarketSchema>;

export const wildcatChainSchema = z.object({
  chainId: z.number(),
  block: z.number(),
  blockTime: z.string(),
  /** Markets the ArchController lists, and how they were sorted. */
  registered: z.number(),
  listed: z.number(),
  /** V1 markets (controller contracts, a different ABI) are not read. `open` of them not closed. */
  v1: z.object({ markets: z.number(), open: z.number(), supplyUsd: z.number() }),
  /** V2 markets under the floor, or closed and under it, or with no asset price. */
  belowFloor: z.object({ markets: z.number(), supplyUsd: z.number() }),
  closedBelowFloor: z.number(),
  unpriced: z.number(),
  /** Registered markets with a read that failed on every attempt. */
  unreadable: z.number(),
});

export const wildcatPriceSchema = z.object({
  key: z.string(),
  usd: z.number(),
  asOf: z.string().nullable(),
  source: z.string(),
});

export const wildcatSnapshotSchema = z.object({
  fetchedAt: z.string(),
  floorUsd: z.number(),
  chains: z.array(wildcatChainSchema),
  prices: z.array(wildcatPriceSchema),
  markets: z.array(wildcatMarketSchema),
});
export type WildcatSnapshot = z.infer<typeof wildcatSnapshotSchema>;

// --- pure helpers --------------------------------------------------------------------------

const BIPS = 10_000;
const RAY = 1e27;

/** A yearly rate (simple, as the contract states it) compounded per second, as Aave's UI does. */
export function wildcatAprToApy(apr: number): number {
  return Math.expm1(YEAR_SECONDS * Math.log1p(apr / YEAR_SECONDS));
}

const units = (v: bigint, decimals: number) => Number(v) / 10 ** decimals;
const isoOf = (sec: number | null) => (sec && sec > 0 ? new Date(sec * 1000).toISOString() : null);

/** Hooks template name as the instance reports it to our two kinds. */
export function wildcatTemplate(version: string | null): 'open-term' | 'fixed-term' | 'other' {
  if (version === 'OpenTermHooks') return 'open-term';
  if (version === 'FixedTermHooks') return 'fixed-term';
  return 'other';
}

/**
 * Who can deposit, as the contracts answer it: see WildcatMarket.access.mode. Sanctions screening
 * applies to every market regardless.
 */
export const wildcatAccess = (m: Pick<WildcatMarket, 'access'>): 'open' | 'credential' | null =>
  m.access.mode;

/** Room left under the cap in asset units, 0 when the cap is 0 or reached. */
export const wildcatRoom = (m: Pick<WildcatMarket, 'capacity' | 'supply'>) =>
  Math.max(0, m.capacity - m.supply);

/** Share of the cap in use; null when the cap is 0 (nothing can be deposited). */
export const wildcatCapacityUsed = (m: Pick<WildcatMarket, 'capacity' | 'supply'>) =>
  m.capacity > 0 ? Math.min(1, m.supply / m.capacity) : null;

/**
 * True when lenders can put money in now: not closed, not delinquent, room under the cap, and the
 * hooks not known to bar deposits. Routes and the strategy simulator offer only these.
 */
export function wildcatOpenForDeposits(
  m: Pick<WildcatMarket, 'isClosed' | 'isDelinquent' | 'capacity' | 'supply'>,
): boolean {
  if (m.isClosed || m.isDelinquent || m.capacity <= 0) return false;
  return m.supply < m.capacity * WILDCAT_FULL_SHARE;
}

/** One raw read to a snapshot market. `prev` carries what only earlier runs know. */
export function toWildcatMarket(
  rawIn: WildcatRaw,
  x: {
    usdPerUnit: number | null;
    delinquentSince: { at: string | null; block: number | null };
    created: { at: string | null; block: number | null };
    history: [number, number][];
  },
): WildcatMarket {
  const raw: WildcatRawParsed = wildcatRawSchema.parse(rawIn);
  const d = raw.asset.decimals;
  const s = raw.state;
  const scale = Number(s.scaleFactor) / RAY;
  const supply = units(raw.totalSupply, d);
  const held = units(raw.totalAssets, d);
  const hooks = raw.hooks;
  const hooked = hooks?.hooked ?? null;
  return {
    chainId: raw.chainId,
    address: raw.address.toLowerCase(),
    name: raw.name.trim(),
    symbol: raw.symbol,
    borrower: raw.borrower.toLowerCase(),
    asset: { address: raw.asset.address.toLowerCase(), symbol: raw.asset.symbol, decimals: d },
    supply,
    held,
    unclaimed: units(s.normalizedUnclaimedWithdrawals, d),
    protocolFees: units(s.accruedProtocolFees, d),
    pendingWithdrawals: units(s.scaledPendingWithdrawals, d) * scale,
    pendingExpiry: isoOf(s.pendingWithdrawalExpiry),
    capacity: units(s.maxTotalSupply, d),
    apr: s.annualInterestBips / BIPS,
    reserveRatio: s.reserveRatioBips / BIPS,
    protocolFee: s.protocolFeeBips / BIPS,
    delinquencyFee: raw.delinquencyFeeBips / BIPS,
    graceSeconds: raw.delinquencyGracePeriod,
    withdrawalCycleSeconds: raw.withdrawalBatchDuration,
    scaleFactor: scale,
    isClosed: s.isClosed,
    isDelinquent: s.isDelinquent,
    graceTracker: s.timeDelinquent,
    delinquentSince: s.isDelinquent ? x.delinquentSince.at : null,
    delinquentSinceBlock: s.isDelinquent ? x.delinquentSince.block : null,
    lastAccrual: new Date(s.lastInterestAccruedTimestamp * 1000).toISOString(),
    access: {
      policy: hooks?.name?.trim() || null,
      template: wildcatTemplate(hooks?.template ?? null),
      mode: !hooked
        ? null
        : !hooked.depositRequiresAccess || hooks?.providers?.anyone === true
          ? 'open'
          : 'credential',
      depositRequiresAccess: hooked ? hooked.depositRequiresAccess : null,
      pullProviders: hooks?.providers?.pull ?? null,
      pushProviders: hooks?.providers?.push ?? null,
      withdrawalRequiresAccess: hooked ? hooked.withdrawalRequiresAccess : null,
      minimumDeposit: hooked ? units(hooked.minimumDeposit, d) : null,
      fixedTermEnd: isoOf(hooked?.fixedTermEndTime ?? null),
      transfersDisabled: hooked ? hooked.transfersDisabled : null,
    },
    createdAt: x.created.at,
    createdBlock: x.created.block,
    supplyUsd: x.usdPerUnit === null ? null : supply * x.usdPerUnit,
    heldUsd: x.usdPerUnit === null ? null : held * x.usdPerUnit,
    history: x.history,
  };
}

/**
 * One reading per UTC day: today's reading replaces an earlier one of the same day, older days
 * keep their last reading. Oldest first, at most `days` days.
 */
export function mergeWildcatHistory(
  prev: readonly (readonly [number, number])[],
  at: number,
  scaleFactor: number,
  days = WILDCAT_HISTORY_DAYS,
): [number, number][] {
  const dayOf = (t: number) => Math.floor(t / 86_400_000);
  const kept = prev
    .filter(([t]) => dayOf(t) !== dayOf(at) && t < at)
    .map(([t, v]) => [t, v] as [number, number]);
  const out = [...kept, [at, scaleFactor] as [number, number]];
  return out.filter(([t]) => t >= at - days * 86_400_000);
}

/**
 * The market's own history of scaleFactor to a share price series for the APY code. `scaleFactor`
 * only grows; a lender who stays earns exactly its change.
 */
export const wildcatSeries = (m: Pick<WildcatMarket, 'history'>) =>
  m.history.map(([t, nav]) => ({ t, nav }));

/** Seconds since a market's delinquency began, at `now` (ms); null when it is not known. */
export function wildcatDelinquentFor(
  m: Pick<WildcatMarket, 'isDelinquent' | 'delinquentSince'>,
  now: number,
) {
  if (!m.isDelinquent || !m.delinquentSince) return null;
  const t = Date.parse(m.delinquentSince);
  return Number.isFinite(t) ? Math.max(0, Math.round((now - t) / 1000)) : null;
}

/** Reserve ratio the market holds against its supply now: reserves over supply. Null at zero supply. */
export function wildcatReserveHeld(
  m: Pick<WildcatMarket, 'held' | 'unclaimed' | 'protocolFees' | 'supply'>,
) {
  const reserve = Math.max(0, m.held - m.unclaimed - m.protocolFees);
  return { reserve, share: m.supply > 0 ? reserve / m.supply : null };
}

/** USD per unit of an asset from the price list, or null when the asset has no price. */
export function wildcatUsdPerUnit(
  symbol: string,
  prices: readonly { key: string; usd: number }[],
): number | null {
  const key = wildcatPriceKey(symbol);
  if (key === null) return null;
  if (key === 'USD') return 1;
  return prices.find((p) => p.key === key)?.usd ?? null;
}

/** Parse a feed's `latestRoundData` answer (8 decimals). */
export const wildcatFeedUsd = (answer: bigint, decimals: number) => Number(answer) / 10 ** decimals;
