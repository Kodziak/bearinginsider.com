const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

/** True when `value` prints as zero at `digits` decimals, so it must carry no sign. */
function roundsToZero(value: number, digits: number): boolean {
  return Number(value.toFixed(digits)) === 0;
}

export function usd(value: number | null | undefined, opts: { compact?: boolean } = {}): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const sign = value < 0 && !roundsToZero(value, 0) ? '−' : '';
  if (opts.compact !== false && abs >= 1_000_000) {
    if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
    return `${sign}$${(abs / 1e6).toFixed(1)}M`;
  }
  if (opts.compact !== false && abs >= 10_000) {
    return `${sign}$${compact.format(abs)}`;
  }
  return `${sign}$${abs.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

export function signedUsd(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const text = usd(value);
  return text.startsWith('−') || text === '$0' ? text : `+${text}`;
}

/** A ratio as a percentage. A value that rounds to zero prints "0.00%", never "-0.00%". */
export function pct(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const scaled = value * 100;
  const text = scaled.toFixed(digits);
  return `${roundsToZero(scaled, digits) ? text.replace('-', '') : text}%`;
}

/**
 * A number already in display units with an explicit "+" or "−" (U+2212) and a suffix: "+0.42 pp",
 * "−1.2%". Zero at this precision prints unsigned ("0.00 pp"), never "−0.00". Use this instead of
 * hand-rolling `v < 0 ? '−' : '+'`.
 */
export function signed(value: number | null | undefined, digits = 2, suffix = ''): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (roundsToZero(value, digits)) return `${(0).toFixed(digits)}${suffix}`;
  return `${value < 0 ? '−' : '+'}${Math.abs(value).toFixed(digits)}${suffix}`;
}

/** Same as `pct` with an explicit "+" or "−" (U+2212). Zero at this precision has no sign. */
export function signedPct(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const scaled = value * 100;
  if (roundsToZero(scaled, digits)) return `${(0).toFixed(digits)}%`;
  return `${scaled < 0 ? '−' : '+'}${Math.abs(scaled).toFixed(digits)}%`;
}

export function num(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  });
}

export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function date(value: string | number | Date, opts: Intl.DateTimeFormatOptions = {}): string {
  return new Date(value).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
    ...opts,
  });
}

/** "NAV 9.7% below its Oct 8 high": the short fact for a tooltip. */
export function belowHighShort(b: { pct: number; highAt: string }): string {
  return `NAV ${pct(b.pct, 1)} below its ${date(b.highAt, { year: undefined })} high`;
}

/** The line for the vault page, with the year and what the 30-day figure measures. */
export function belowHighLong(b: { pct: number; highAt: string }): string {
  return `NAV is ${pct(b.pct, 1)} below its ${date(b.highAt)} high; the 30-day figure annualises the move since then`;
}

export function ago(value: string | number | Date): string {
  const ms = Date.now() - new Date(value).getTime();
  const min = Math.round(ms / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

/** Yield landscape size split: under it one depositor can move a product's yield. */
export const YIELD_SIZE_SPLIT = 50_000_000;

/** A round axis amount without the trailing ".0": $50M, $1B. */
export const usdRound = (v: number) => usd(v).replace(/\.0+([MB])/, '$1');

export const CATEGORY_LABEL: Record<string, string> = {
  tbill: 'T-bills',
  'fixed-income': 'Fixed income',
  'private-credit': 'Private credit',
  basis: 'Basis and market-neutral',
  lending: 'Lending',
  strategy: 'DeFi strategy',
  'leveraged-yield': 'Leveraged yield',
  other: 'Other',
};

export const CHAIN_SHORT: Record<number, string> = {
  1: 'ETH',
  42161: 'ARB',
  143: 'MON',
  57073: 'INK',
  501: 'SOL',
  148: 'XLM',
  784: 'SUI',
  8453: 'BASE',
  14: 'FLR',
  999: 'HYPE',
  43114: 'AVAX',
  4114: 'CIT',
  196: 'XLAY',
  56: 'BNB',
  9745: 'XPL',
  988: 'STABLE',
  25363: 'FLU',
  4153: 'RISE',
  31612: 'MEZO',
  4217: 'TEMP',
  98866: 'PLUME',
  1672: 'PHAR',
  5042: 'ARC',
  4663: 'RBH',
};

export const EXPLORER: Record<number, string> = {
  1: 'https://etherscan.io/address/',
  42161: 'https://arbiscan.io/address/',
  143: 'https://monadscan.com/address/',
  57073: 'https://explorer.inkonchain.com/address/',
  // Upshift's other EVM mainnets, explorers as chainid.network lists them.
  8453: 'https://basescan.org/address/',
  14: 'https://mainnet.flarescan.com/address/',
  999: 'https://hyperevmscan.io/address/',
  43114: 'https://snowscan.xyz/address/',
  4114: 'https://explorer.mainnet.citrea.xyz/address/',
  196: 'https://www.oklink.com/xlayer/address/',
  56: 'https://bscscan.com/address/',
  9745: 'https://plasmascan.to/address/',
  988: 'https://stablescan.xyz/address/',
  25363: 'https://fluentscan.xyz/address/',
  4153: 'https://explorer.risechain.com/address/',
  31612: 'https://explorer.mezo.org/address/',
  4217: 'https://explore.tempo.xyz/address/',
  // Plume mainnet, where Nest vault accounting lives (explorer.plume.org, Blockscout).
  98866: 'https://explorer.plume.org/address/',
  // Pharos mainnet (pharosscan.xyz, the explorer chainid.network lists).
  1672: 'https://pharosscan.xyz/address/',
  // Stellar (pseudo chain id 148) contracts and Sui (784) objects: no /tx/ twin of these paths.
  148: 'https://stellar.expert/explorer/public/contract/',
  784: 'https://suiscan.xyz/mainnet/object/',
  // Solana (pseudo chain id 501, see SOLANA_CHAIN_ID): Solscan, base58 accounts and signatures.
  501: 'https://solscan.io/account/',
};

export const ROLE_LABEL: Record<string, string> = {
  'midas.token': 'Token',
  'midas.feed': 'NAV feed',
  'midas.deposit_vault': 'Deposit vault',
  'midas.redemption_vault': 'Redemption vault',
  'accountable.shares': 'Shares (ERC-4626)',
  'accountable.loan': 'Loan contract',
  'morpho.vault': 'Vault (ERC-4626)',
  'avant.senior': 'savkBTC (ERC-4626)',
  'avant.junior': 'avkBTCx (price feed)',
  'avant.shares': 'Share token',
  'avant.price_storage': 'Price feed (PriceStorage)',
  'atoma.shares': 'Vault and share token (ERC-4626)',
  'lagoon.vault': 'Vault (ERC-7540)',
  'ember.shares': 'Ember vault and share token',
  'pareto.shares': 'AA tranche token (share)',
  'pareto.vault': 'Vault (IdleCDOEpochVariant)',
  'pareto.strategy': 'Strategy (borrower facility)',
  'wildcat.market': 'Market contract and rebasing token',
  'concrete.vault': 'Vault and share token (ERC-4626)',
  'concrete.strategy': 'Strategy',
  'blockhouse.shares': 'Bedrock share token (Pareto AA tranche)',
  'blockhouse.tranche': 'Royco tranche token',
  'euler.vault': 'Lending vault (EVK, ERC-4626)',
  'euler.irm': 'Interest rate model',
  'euler.governor': 'Governor',
  'euler.hook': 'Hook target',
};

export function initials(name: string): string {
  const clean = name.replace(/^m(?=[A-Z])/, 'm');
  const words = clean.split(/[\s-]+/).filter(Boolean);
  if (words.length > 1) return (words[0]![0]! + words[1]![0]!).toUpperCase();
  return clean.slice(0, 2);
}

export function chainLabel(id: number): string {
  return CHAIN_NAME[id] ?? `Chain ${id}`;
}

/**
 * Names the chains give themselves. 999 is HyperEVM (chainid.network lists the Wanchain testnet
 * under it); 148, 501 and 784 are pseudo ids for Stellar, Solana and Sui (SLIP-44 coin types).
 */
const CHAIN_NAME: Record<number, string> = {
  1: 'Ethereum',
  42161: 'Arbitrum',
  143: 'Monad',
  57073: 'Ink',
  501: 'Solana',
  148: 'Stellar',
  784: 'Sui',
  8453: 'Base',
  14: 'Flare',
  999: 'HyperEVM',
  43114: 'Avalanche',
  4114: 'Citrea',
  196: 'X Layer',
  56: 'BNB Chain',
  9745: 'Plasma',
  988: 'Stable',
  25363: 'Fluent',
  4153: 'RISE',
  31612: 'Mezo',
  4217: 'Tempo',
  98866: 'Plume',
  1672: 'Pharos',
  5042: 'Arc',
  4663: 'Robinhood Chain',
};

export const PROVIDER_NAME: Record<string, string> = {
  midas: 'Midas',
  accountable: 'Accountable',
  morpho: 'Morpho',
  avant: 'Avant',
  atoma: 'Atoma',
  lagoon: 'Lagoon',
  euler: 'Euler',
  kamino: 'Kamino',
  upshift: 'Upshift',
  nest: 'Nest (Plume)',
  ember: 'Ember',
  wildcat: 'Wildcat',
  concrete: 'Concrete',
  blockhouse: 'Blockhouse',
  sky: 'Sky',
  ethena: 'Ethena',
  spark: 'Spark',
  maple: 'Maple',
  fluid: 'Fluid',
  circle: 'Circle',
  centrifuge: 'Centrifuge',
  tydro: 'Tydro',
  pareto: 'Pareto',
  curvance: 'Curvance',
};

/** Block explorer page for a transaction on a chain we track, or null for an unknown chain. */
export function txUrl(chainId: number, txHash: string): string | null {
  const base = EXPLORER[chainId];
  // Only explorers with an /address/ or /account/ path have a /tx/ twin (Stellar and Sui do not).
  return base && /\/(address|account)\/$/.test(base)
    ? `${base.replace(/\/(address|account)\/$/, '/tx/')}${txHash}`
    : null;
}

/** "Dec 8, 2026, 19:03 UTC": date and time in UTC, for as-of lines. */
export function utcStamp(value: string | number | Date): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return `${date(d)}, ${d.toISOString().slice(11, 16)} UTC`;
}

/**
 * Providers that issue their own products. Their curator field names a sponsor or manager
 * (Superstate on a Midas product), so lists say "Midas · issuer" and pages show no curator.
 */
export const ISSUER_RUN: ReadonlySet<string> = new Set(['midas', 'avant', 'atoma']);
