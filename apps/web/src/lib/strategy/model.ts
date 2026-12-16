/**
 * The strategy a reader draws on /strategies, and the list of places it can use. Types only plus
 * the limits: pure and safe for the browser (no zod, see client-bundle.test.ts).
 *
 * A strategy is boxes joined by arrows. An arrow is a flow of money: it carries part of what its
 * first box puts out into the second one.
 */
import type { Family } from '../asset-routes';

// --- catalog: what the data knows ------------------------------------------------------------

/** One token on one chain. The key is `chain:symbol`, with an address when the symbol is taken. */
export interface Token {
  key: string;
  symbol: string;
  chain: number;
  family: Family;
  logo: string | null;
  usd: number | null;
  priceAt: string | null;
  priceSource: string | null;
  /** Share token of a product we track: it earns the product's APY wherever it sits. */
  product?: {
    slug: string;
    name: string;
    apy: number | null;
    apyLabel: string | null;
    asOf: string | null;
    source: string;
  };
}

/** A vault or a lending market that takes one token. */
export interface Place {
  id: string;
  kind: 'vault' | 'supply';
  /** Token key it takes. */
  token: string;
  name: string;
  detail: string;
  href: string;
  logo: string | null;
  apy: number | null;
  apyLabel: string | null;
  apyNote: string | null;
  unranked: string | null;
  /** Reward rate stated beside the APY; never added to it. */
  rewardsApr: number | null;
  exit: { label: string; basis: string | null } | null;
  /** 'KYC', 'Whitelist only'…; null when anyone can deposit or we hold nothing. */
  access: string | null;
  tvlUsd: number | null;
  roomUsd: number | null;
  roomLabel: string | null;
  /** Product whose shares a deposit returns, for borrowing against them. */
  slug: string | null;
  source: string;
  asOf: string | null;
}

/** One way to borrow: this collateral against this loan token, in one market or pool. */
export interface Pair {
  id: string;
  venue: string;
  href: string;
  collateral: string;
  /** Aave style pools: the supply place of the same reserve, whose deposit can back the loan. */
  reserve: string | null;
  loan: string;
  maxLtv: number;
  liqLtv: number;
  eMode: string | null;
  borrowApy: number;
  /** Stored rates of the loan and of the collateral's supply side (past.ts). */
  borrowKey: string;
  supplyKey: string | null;
  /** What the venue itself pays on the collateral, on top of the token's own yield. */
  supplyApy: number;
  availableUsd: number;
  source: string;
  asOf: string | null;
}

/** A leveraged-yield pairing: deposit, borrow the same token, deposit again. */
export interface Loop {
  id: string;
  token: string;
  name: string;
  detail: string;
  href: string;
  logo: string | null;
  venue: string;
  /** Stored rates of the two sides (past.ts). */
  earnKey: string;
  borrowKey: string;
  collateralApy: number | null;
  borrowApy: number;
  maxLtv: number;
  liqLtv: number;
  availableUsd: number;
  exit: { label: string; basis: string | null } | null;
  source: string;
  asOf: string | null;
}

/** Aave style pool as it travels to the browser: its pairs are derived there (catalog.ts). */
export interface Pool {
  key: string;
  name: string;
  source: string;
  asOf: string;
  /** [token, asset address, supply place id, page, LTV, liquidation LTV, supply APY, isolated] */
  collateral: [string, string, string, string, number, number, number, 0 | 1][];
  /** [token, asset address, borrow APY, available USD, borrowable in isolation] */
  debt: [string, string, number, number, 0 | 1][];
  /** [label, LTV, liquidation LTV, collateral indexes, debt indexes] */
  eModes: [string, number, number, number[], number[]][];
}

export interface CatalogWire {
  tokens: Token[];
  places: Place[];
  pools: Pool[];
  pairs: Pair[];
  loops: Loop[];
  now: number;
}

// --- the strategy ----------------------------------------------------------------------------

export type BoxKind = 'start' | 'deposit' | 'borrow' | 'loop' | 'convert' | 'hold';

interface Base {
  id: string;
  x: number;
  y: number;
  /** Name when it was added, so a box whose place left our data still says what it was. */
  label: string;
}
/** Rates when the box was added, to set beside today's. */
export interface Seen {
  apy: number | null;
  borrowApy?: number | null;
  at: number;
}
export interface StartBox extends Base {
  kind: 'start';
  token: string;
  amount: number;
}
export interface DepositBox extends Base {
  kind: 'deposit';
  place: string;
  /** The reader's own rate, in place of the stated one. */
  apy: number | null;
  seen: Seen | null;
}
export interface BorrowBox extends Base {
  kind: 'borrow';
  pair: string;
  /** Loan as a share of the collateral's value. */
  ltv: number;
  borrowApy: number | null;
  seen: Seen | null;
}
export interface LoopBox extends Base {
  kind: 'loop';
  loop: string;
  /** Times the borrowed money is deposited again. */
  repeats: number;
  /** Share of the collateral borrowed in each repeat. */
  ltv: number;
  apy: number | null;
  borrowApy: number | null;
  seen: Seen | null;
}
/** Swap, or move to another chain, or both: whatever comes in leaves as `token`. */
export interface ConvertBox extends Base {
  kind: 'convert';
  token: string;
  /** Cost typed by the reader, share of the amount. */
  cost: number;
}
export interface HoldBox extends Base {
  kind: 'hold';
}
export type Box = StartBox | DepositBox | BorrowBox | LoopBox | ConvertBox | HoldBox;

export interface Arrow {
  id: string;
  from: string;
  to: string;
  /** 'pct': share (0..1) of what the first box puts out; 'amount': units of its token. */
  mode: 'pct' | 'amount';
  value: number;
}

export interface Strategy {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  boxes: Box[];
  arrows: Arrow[];
  /**
   * USD prices typed by the reader, by token key. Where we hold a price, this is the price after
   * the plan is opened (what if it moves); where we hold none, the price used throughout.
   */
  prices: Record<string, number>;
  /** Prices when the plan was made, to set beside today's. */
  seenPrices: Record<string, number>;
}

export const MAX_BOXES = 60;
export const MAX_ARROWS = 120;
export const MAX_REPEATS = 30;
export const HORIZONS = [30, 90, 365] as const;
