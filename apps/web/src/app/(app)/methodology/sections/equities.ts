import { DEX_RULE } from '@bearing/core';
import { PREMIUM_MAX_GAP_MS } from '@/lib/equity-price-rule';
import type { Entry, Section } from '../content';

const gapMinutes = Math.round(PREMIUM_MAX_GAP_MS / 60_000);

/** Tokenized stocks and funds: how supply, price and TVL are counted, per issuer. */
export function equitiesSection(): Section {
  return {
    id: 'equities',
    title: 'Tokenized equities',
    lead: 'Tokenized stocks and funds come from five issuers: xStocks (Backed), Robinhood, Coinbase, Ondo and Backpack Securities. Each issuer counts supply and price its own way, so tokens of different issuers are listed side by side and never added into one figure.',
    entries: [
      {
        title: 'Supply, price and TVL',
        body: 'Supply is the number of tokens in existence, from the issuer or from our own on-chain read. Price is the issuer’s reference price, which is not a trade. TVL is supply × that price, and only for tokens where the issuer gives a price. A token with no price shows supply and no value, and is left out of every TVL. Where a token’s multiplier is not 1, one token is not one share. Issuer figures are not audited by us.',
      },
      {
        title: 'How supply is read',
        body: 'Supply is the token supply the contract or the mint reports, divided by its decimals, without the multiplier applied: share-equivalent supply is token supply × multiplier. On EVM chains the multiplier is read from the token contract (uiMultiplier). On Solana, Token-2022 mints can carry a scaled-UI multiplier that changes the amount a wallet shows; we read it from the mint and show it on its own. Tokens held by the issuer’s own exchange count and are not removed.',
      },
      {
        title: 'Which tokens are listed',
        body: 'A stock that several issuers tokenize has one token from each. Tokens with no supply are hidden unless you ask for them, and a stock is listed in the table when at least one of its tokens has supply. A token counts as used in DeFi when a lending market or vault we track takes it, matched by chain and contract address.',
      },
      {
        title: 'Matching tokens to a stock',
        body: 'Tokens are matched on the underlying ticker and on the ISIN from xStocks, Robinhood and Coinbase. Ondo’s published ISINs are not used, as some point at another company. A Backpack token has no ISIN on chain: it joins a stock by ticker only when that ticker matches exactly one ISIN at the other issuers.',
      },
      {
        title: 'xStocks (Backed)',
        collapsed: true,
        body: '',
        list: [
          'Supply is Backed’s reported circulating supply. Price is Backed’s indicative quote, fetched by us.',
          'TVL is circulating supply × the quote.',
          'Supply outside Backed’s wallets is on-chain total supply minus the system wallets Backed lists, on the EVM chains we read. It is an upper bound on what holders have, not circulating supply, because Backed’s own circulating figure leaves out more than the listed wallets.',
          'Corporate actions, trading hours and allowed operations are copied from Backed’s API and not interpreted by us. The names, ISINs and token list, the proof-of-reserves share holdings, the indicative quote and the dividend and split amounts exist only in Backed’s API.',
          'Read from the token contracts: total supply and the multiplier on every chain we track, the paused state (isPaused) of each token at the same block, and the multiplier changes on Ethereum (the log each token emits with the new multiplier and the time it applies). A pause shown here is the contract’s state; the halt flag in Backed’s API is a separate field.',
        ],
      },
      {
        title: 'Robinhood',
        collapsed: true,
        body: '',
        list: [
          'Supply is our on-chain total supply on its one chain.',
          'Price is the token’s bid/ask midpoint, and TVL is supply × that midpoint.',
        ],
      },
      {
        title: 'Coinbase',
        collapsed: true,
        body: '',
        list: [
          'Supply is our on-chain total supply on its one chain.',
          'Price is the NAV Coinbase publishes, and TVL is supply × NAV, only where Coinbase has a feed.',
        ],
      },
      {
        title: 'Ondo',
        collapsed: true,
        body: '',
        list: [
          'Each chain has its own contract, bridged between chains, so supply is shown per chain and never added up. The largest single chain is shown where one figure is needed.',
          'Ondo gives no price without an API key, so its tokens show supply and no value, and no Ondo value is in any TVL. A trading price is shown where an on-chain pool passes our rule.',
        ],
      },
      {
        title: 'Backpack Securities',
        collapsed: true,
        body: '',
        list: [
          'Each token is a receipt for a pro rata entitlement under a bare trust of Trek Nexus Markets Ltd.',
          'Supply is the mint’s own supply on Solana, read by us from one wallet that holds an account for each token. Only mints with supply above zero are listed.',
          'We read no price, so no Backpack value is in any TVL.',
        ],
      },
      {
        title: 'Supply by chain',
        collapsed: true,
        body: '',
        list: [
          'System wallets: the addresses Backed lists as its own, for example pre-minted inventory.',
          'Outside system wallets: total supply on the chain minus the balances of those wallets.',
          'Not tracked: chains we do not read are listed with their contract. No remainder is inferred for them.',
        ],
      },
      {
        title: 'Trading price and premium',
        collapsed: true,
        body: '',
        list: [
          `Trading price: ${DEX_RULE}`,
          `Premium or discount: trading price ÷ reference price − 1, both per token. It is computed only when the two prices are at most ${gapMinutes} minutes apart, the underlying’s exchange was in its regular session at both times, and the token is not halted. Otherwise both prices are shown with the reason.`,
          'The token can trade while the underlying exchange is closed, such as at weekends and on holidays. No premium is computed then.',
        ],
      },
      {
        title: 'Corporate actions',
        collapsed: true,
        body: '',
        list: [
          'Multiplier: the number of underlying shares one token stands for. Balances are scaled by it, so a cash dividend reinvested by raising the multiplier grows balances with no mint or transfer, and supply steps on a corporate action.',
          'Status: copied from Backed’s API and not interpreted by us.',
          'Multiplier changes are also read from the token contracts on Ethereum: the new multiplier, the time it takes effect and the block it was set in. They carry no amount in dollars, so the dividend and split amounts stay Backed’s.',
        ],
      },
    ],
  };
}

/** What the incident list covers, beyond the detection rules the events section already states. */
export function incidentCoverageEntries(): Entry[] {
  return [
    {
      title: 'What the incident list covers',
      body: 'For every provider we show, we search public sources for depegs, exploits, pauses, defaults, withdrawal limits and regulator action. A provider with no entry has none that we found, which does not mean nothing happened. The provider filter on the incidents page offers only providers that an incident names, and an empty result for a filter is not proof that nothing happened.',
    },
  ];
}
