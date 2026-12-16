// Search titles and descriptions for tokenized equity pages. Searches name the token by its
// ticker and issuer ("amatx", "be robinhood"), so those lead; the long legal name is shortened.
import { datasetJsonLd, fit } from './seo';

/** Room for a title before the root template's " · BearingInsider" (17): 78 in all at most. */
export const TITLE_MAX = 61;
export const DESCRIPTION_MAX = 160;

const TAILS = [
  /\s+xStock$/i,
  /\s+(?:Class [A-Z] )?(?:Common|Ordinary) (?:Stock|Shares)$/i,
  /\s+American Depositary (?:Shares|Receipts)$/i,
  /,?\s+(?:Inc\.?|Incorporated|Corporation|Corp\.?|Company|Co\.?|Ltd\.?|Limited|plc|N\.V\.|S\.A\.|SE|AG|Holdings?)$/i,
];

/** "Applied Materials, Inc. xStock" -> "Applied Materials". Fund names keep their own wording. */
export function shortName(name: string): string {
  let out = name.trim();
  for (let changed = true; changed;) {
    changed = false;
    for (const rx of TAILS) {
      const next = out.replace(rx, '').trim();
      if (next && next !== out) {
        out = next;
        changed = true;
      }
    }
  }
  // "T. Rowe Price Exchange-Traded Funds, Inc. T. Rowe Price Technology ETF": the fund, not the trust.
  const fund = out.match(/^.*(?:Inc\.|Trust)\s+(.+\b(?:ETF|Fund))$/);
  return fund ? fund[1]! : out;
}

const kindOf = (name: string) => (/\bETF\b|\bFund\b|\bTrust\b/.test(name) ? 'ETF' : 'stock');

export interface EquityTokenMeta {
  name: string;
  symbol: string;
  underlyingSymbol: string | null;
  issuer: string;
  issuerName: string;
}

export function equityTokenTitle(e: EquityTokenMeta): string {
  const short = shortName(e.name);
  if (e.issuer === 'xstocks')
    return fit(
      [
        `${e.symbol}: ${short} xStock supply, TVL and chains`,
        `${e.symbol}: ${short} xStock supply and chains`,
        `${e.symbol}: ${short} xStock`,
      ],
      TITLE_MAX,
    );
  return fit(
    [
      `${e.symbol} ${e.issuerName} token: ${short} supply and chains`,
      `${e.symbol} ${e.issuerName} token: ${short}`,
    ],
    TITLE_MAX,
  );
}

export function equityTokenDescription(e: EquityTokenMeta): string {
  const short = shortName(e.name);
  const under =
    e.underlyingSymbol && e.underlyingSymbol !== e.symbol ? ` (${e.underlyingSymbol})` : '';
  const kind = kindOf(e.name);
  if (e.issuer === 'xstocks')
    return fit(
      [
        `${e.symbol} is the xStock on ${short}${under}, a tracker certificate from Backed. TVL, supply by chain, multiplier and corporate actions, with source and date.`,
        `${e.symbol} is the xStock on ${short}${under}: TVL, supply by chain, multiplier and corporate actions, with source and date.`,
      ],
      DESCRIPTION_MAX,
    );
  const priced = e.issuer === 'ondo' || e.issuer === 'backpack' ? '' : ', price and TVL';
  // "Bloom Energy stock", but "T. Rowe Price Technology ETF" as it is.
  const what = kind === 'ETF' && /\b(?:ETF|Fund|Trust)\b/.test(short) ? short : `${short} ${kind}`;
  return fit(
    [
      `${e.symbol} is ${e.issuerName}'s tokenized ${what}${under}. Supply by chain from our on-chain reads, multiplier${priced}, and the other issuers' tokens, with source and date.`,
      `${e.symbol} is ${e.issuerName}'s tokenized ${what}${under}: supply by chain, multiplier${priced}, with source and date.`,
    ],
    DESCRIPTION_MAX,
  );
}

const list = (items: string[]) =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

export interface EquityStockMeta {
  name: string;
  ticker: string;
  issuers: string[];
  tokens: number;
  chains: number;
}

export function equityStockTitle(s: EquityStockMeta): string {
  const short = shortName(s.name);
  const kind = kindOf(s.name);
  const head = `${short} (${s.ticker})`;
  if (s.tokens > 1)
    return fit(
      [
        `${head} tokenized ${kind}: ${s.tokens} tokens compared`,
        `${s.ticker} tokenized ${kind}: ${s.tokens} tokens compared`,
      ],
      TITLE_MAX,
    );
  return fit(
    [
      `${head} tokenized ${kind}: ${s.issuers[0]} token`,
      `${head}: ${s.issuers[0]} token`,
      `${s.ticker} tokenized ${kind}: ${s.issuers[0]} token`,
    ],
    TITLE_MAX,
  );
}

export function equityStockDescription(s: EquityStockMeta): string {
  const short = shortName(s.name);
  const tokens = `${s.tokens} ${s.tokens === 1 ? 'token' : 'tokens'}`;
  const chains = `${s.chains} ${s.chains === 1 ? 'chain' : 'chains'}`;
  return fit(
    [
      `${short} (${s.ticker}) as ${tokens} from ${list(s.issuers)} on ${chains}. Supply, price, TVL where the issuer gives a price and multiplier for each, with source and date.`,
      `${short} (${s.ticker}) as ${tokens} from ${list(s.issuers)} on ${chains}: supply, price, TVL and multiplier, with source and date.`,
      `${s.ticker} as ${tokens} from ${list(s.issuers)} on ${chains}: supply, price, TVL and multiplier, with source and date.`,
    ],
    DESCRIPTION_MAX,
  );
}

/** Dataset JSON-LD for one issuer's token page. */
export function equityTokenDataset(
  e: EquityTokenMeta & { slug: string; chains: { blockTime: string | null }[] },
) {
  return datasetJsonLd({
    name: equityTokenTitle(e),
    description: equityTokenDescription(e),
    path: `/equities/${e.slug}`,
    keywords: ['tokenized stock', e.symbol, e.underlyingSymbol ?? e.name, e.issuerName],
    variableMeasured: ['Circulating supply', 'Supply by chain', 'Multiplier', 'TVL (USD)'],
    isBasedOn: e.issuerName,
    dateModified: e.chains
      .map((c) => c.blockTime)
      .filter((v): v is string => !!v)
      .toSorted()
      .at(-1),
  });
}
