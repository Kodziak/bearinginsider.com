/**
 * What a product does, what it is exposed to and who holds or manages the assets, in the issuer's
 * own words, shortened. Reviewed data: each fact was read at its source on `checkedAt`; a field
 * the issuer does not publish is left out, and `notPublished` says so. No ratings.
 */

export interface SourcedFact {
  text: string;
  /** Primary source: the issuer's docs, app, API or contract. */
  url: string;
}

export interface ProductProfile {
  /** Whose words these are, for the attribution line ("Midas docs", "Plume app"). */
  per: string;
  strategy: SourcedFact;
  exposure?: SourcedFact;
  /** Custodian, administrator or counterparty that holds or owes the assets. */
  custody?: SourcedFact;
  manager?: SourcedFact;
  /** Fees as the issuer states them. */
  fees?: SourcedFact;
  /** Facts looked for and not published by the issuer, in a few words each. */
  notPublished?: string[];
  checkedAt: string;
}

const CHECKED = '2026-12-15';

export const PRODUCT_PROFILES: Record<string, ProductProfile> = {
  'midas-mhyper': {
    per: 'the Midas key information document (Jul 17, 2026)',
    strategy: {
      text: 'A certificate tracking a notional reference portfolio managed by Hyperithm: market-neutral, delta-neutral at all times, gross leverage at most 8x NAV. At issue: 50% basis trading arbitrage, 30% DeFi strategies, 20% liquidity provision.',
      url: 'https://3475141875-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FMndxFHqGeA4nzBBeKDTV%2Fuploads%2FqxJ15CZ9MGultQG520Qt%2FKID_mHYPER%20en.pdf?alt=media&token=df5abfa4-f007-462a-83be-c06b7563ab0a',
    },
    exposure: {
      text: 'The investment universe includes DeFi strategies, basis and statistical arbitrage and market making on exchanges (only pre-approved top-tier exchanges), OTC lending to vetted institutions, derivatives and tokenised real-world assets. There is no actual portfolio of assets held for holders.',
      url: 'https://3475141875-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FMndxFHqGeA4nzBBeKDTV%2Fuploads%2FqxJ15CZ9MGultQG520Qt%2FKID_mHYPER%20en.pdf?alt=media&token=df5abfa4-f007-462a-83be-c06b7563ab0a',
    },
    custody: {
      text: 'The counterparty is the issuer, Midas Software GmbH: a holder’s claim is a qualified subordinated claim against it alone, and no security or collateral is granted for this series. No custodian is named.',
      url: 'https://3475141875-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FMndxFHqGeA4nzBBeKDTV%2Fuploads%2FqxJ15CZ9MGultQG520Qt%2FKID_mHYPER%20en.pdf?alt=media&token=df5abfa4-f007-462a-83be-c06b7563ab0a',
    },
    manager: {
      text: 'Hyperithm LLC (Republic of Korea), as investment manager. Midas Software GmbH is issuer and calculation agent.',
      url: 'https://3475141875-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FMndxFHqGeA4nzBBeKDTV%2Fuploads%2FqxJ15CZ9MGultQG520Qt%2FKID_mHYPER%20en.pdf?alt=media&token=df5abfa4-f007-462a-83be-c06b7563ab0a',
    },
    fees: {
      text: 'Performance fee 20% of positive performance and management fee 0%, both deducted within the NAV; no entry fee; standard redemption free; instant redemption 0.5%. The redemption vault’s events show the same 0.5% on instant redemptions.',
      url: 'https://3475141875-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FMndxFHqGeA4nzBBeKDTV%2Fuploads%2FqxJ15CZ9MGultQG520Qt%2FKID_mHYPER%20en.pdf?alt=media&token=df5abfa4-f007-462a-83be-c06b7563ab0a',
    },
    checkedAt: CHECKED,
  },
  'midas-mtbill': {
    per: 'the Midas key information document and final terms',
    strategy: {
      text: 'A certificate tracking a notional basket of US short-term Treasury bills (100% at issue).',
      url: 'https://3475141875-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FMndxFHqGeA4nzBBeKDTV%2Fuploads%2FUDquVH8yRhSxnVqxp0X4%2F20260714_mTBILL_FT_signed_final.pdf?alt=media&token=bf215cdc-f549-474d-8ca9-5a1810fabeb8',
    },
    exposure: {
      text: 'Collateral may be T-bills, funds or ETFs of T-bills, Treasury notes, Treasury repo or liquid USD; the KID notes it need not match the underlying.',
      url: 'https://3475141875-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FMndxFHqGeA4nzBBeKDTV%2Fuploads%2FUDquVH8yRhSxnVqxp0X4%2F20260714_mTBILL_FT_signed_final.pdf?alt=media&token=bf215cdc-f549-474d-8ca9-5a1810fabeb8',
    },
    custody: {
      text: 'Collateral is held with Maerki Baumann & Co. AG, Zurich, as custodian, under security in favour of Ankura Trust Company LLC as security agent for holders of the series.',
      url: 'https://3475141875-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FMndxFHqGeA4nzBBeKDTV%2Fuploads%2FYwU1Z5K7TCpuFJhWe8tQ%2FKID_mTBILL%20en.pdf?alt=media&token=6aad973f-7404-4bf8-beae-3b91c7119a5a',
    },
    fees: {
      text: 'Performance fee 5% of positive performance and management fee 0%, deducted within the NAV (KID). Instant redemption fee 0.07% (final terms). Standard redemption: no fee per the KID, up to 0.05% per the final terms.',
      url: 'https://3475141875-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2FMndxFHqGeA4nzBBeKDTV%2Fuploads%2FYwU1Z5K7TCpuFJhWe8tQ%2FKID_mTBILL%20en.pdf?alt=media&token=6aad973f-7404-4bf8-beae-3b91c7119a5a',
    },
    notPublished: ['an investment manager (none is named for this product type)'],
    checkedAt: CHECKED,
  },
  'nest-opal-vault': {
    per: 'Plume app',
    strategy: {
      text: 'Takes stablecoin deposits and allocates them to BlackOpal’s LiquidStone II fund, which invests in FX-hedged, short-dated Brazilian credit card receivables, and to Superstate’s USCC market-neutral strategy for liquidity.',
      url: 'https://app.plume.org/vaults/nest-opal-vault',
    },
    exposure: {
      text: 'Settlement depends on the fund’s liquidity, which targets about 20% liquid reserve and about 80% credit card receivables with a 45-day average maturity.',
      url: 'https://app.plume.org/vaults/nest-opal-vault',
    },
    custody: {
      text: 'The fund, LiquidStone II, is a limited liability company administered by Agio Fund Services. Asset issuers: Superstate and BlackOpal.',
      url: 'https://app.plume.org/vaults/nest-opal-vault',
    },
    manager: { text: 'BlackOpal.', url: 'https://app.plume.org/vaults/nest-opal-vault' },
    notPublished: ['a custodian for the fund’s assets'],
    checkedAt: CHECKED,
  },
  'upshift-1-0x74ad2f789ed583dbd141bbdafc673fe1f033718b': {
    per: 'Upshift',
    strategy: {
      text: 'USD-denominated yield strategies executed on-chain across DeFi protocols.',
      url: 'https://api.upshift.finance/v1/tokenized_vaults/0x74ad2f789ed583dbd141bbdafc673fe1f033718b',
    },
    exposure: {
      text: 'Positions on Dec 15, 2026: about 43% in the Aave v4 Sentora RLUSD yield spoke, 27% in Sentora Huma PST, 26% idle or in Sentora’s Stellar vaults, 3% on Morpho.',
      url: 'https://api.upshift.finance/api/v1/upshift/positions/0x74ad2f789ed583dbd141bbdafc673fe1f033718b?chain_id=1',
    },
    custody: {
      text: 'Held by the vault contract. Upshift’s docs state a curator can never withdraw user funds to an external address; capital moves only between the vault, its subaccount and whitelisted strategy contracts.',
      url: 'https://docs.upshift.finance/curators/overview',
    },
    manager: {
      text: 'Sentora, as strategist.',
      url: 'https://app.upshift.finance/vaults/ethereum/sentora-usd',
    },
    checkedAt: CHECKED,
  },
  'upshift-148-calfcz4ty2clhdhnjwczx6jkygupv7p3gnq3uvabxne5jcv2e774apum': {
    per: 'Upshift',
    strategy: {
      text: 'A vault on Stellar that takes native Stellar USDC and mints sentUSDC shares. No further strategy is published.',
      url: 'https://app.upshift.finance/vaults/stellar/sentora-usdc',
    },
    custody: {
      text: 'Held by the vault contract; Upshift’s docs state capital moves only between the vault, its subaccount and whitelisted strategy contracts.',
      url: 'https://docs.upshift.finance/curators/overview',
    },
    manager: {
      text: 'Sentora, as strategist.',
      url: 'https://app.upshift.finance/vaults/stellar/sentora-usdc',
    },
    notPublished: ['the strategies the USDC is deployed to'],
    checkedAt: CHECKED,
  },
  'kamino-a2wsxha7pf4b2ukvfxocb6taap9ipfpjam6omkgde5bk': {
    per: 'Kamino',
    strategy: {
      text: 'A Kamino vault that lends PYUSD to Kamino Lend reserves in the weights its allocation admin sets. The reserves and their shares are under Allocations.',
      url: 'https://github.com/Kamino-Finance/kvault',
    },
    custody: {
      text: 'Held by the Kamino vault program on Solana; no custodian. Fees per Kamino’s API: 10% performance, no management fee.',
      url: 'https://api.kamino.finance/kvaults/vaults/A2wsxhA7pF4B2UKVfXocb6TAAP9ipfPJam6oMKgDE5BK',
    },
    notPublished: ['a named curator (Sentora appears only in the vault’s name)'],
    checkedAt: CHECKED,
  },
  'accountable-602061541': {
    per: 'Accountable',
    strategy: {
      text: 'AUSD deposited into the vault is lent to Valos, which runs a private credit portfolio lending to established institutions across the crypto industry.',
      url: 'https://yield.accountable.capital/api/loan/602061541',
    },
    exposure: {
      text: 'Borrowers include market makers, prime brokers, exchanges and custodians. Deposits are backed by loan receivables those institutions owe Valos.',
      url: 'https://yield.accountable.capital/api/loan/602061541',
    },
    custody: {
      text: 'The counterparty is Valos, the borrower of the vault’s AUSD. No custodian is named.',
      url: 'https://yield.accountable.capital/api/loan/602061541',
    },
    manager: {
      text: 'Valos, a digital asset manager specialising in private credit.',
      url: 'https://yield.accountable.capital/api/loan/602061541',
    },
    checkedAt: CHECKED,
  },
  'accountable-601091250': {
    per: 'Accountable',
    strategy: {
      text: 'Hyperithm deploys the vault’s USDC into delta-neutral trading strategies, including Pendle PTs, leveraged interest-rate arbitrage on lending apps, liquidity provision and funding-rate arbitrage.',
      url: 'https://yield.accountable.capital/api/loan/601091250',
    },
    custody: {
      text: 'The counterparty is Hyperithm, the borrower. Its reserves dashboard, linked from the vault, lists assets on Binance, on Hyperliquid and in securities. No custodian is named.',
      url: 'https://accountable.hyperithm.com:10443/dashboard',
    },
    manager: {
      text: 'Hyperithm, a crypto hedge fund manager founded in 2018, based in Tokyo and Seoul.',
      url: 'https://yield.accountable.capital/api/loan/601091250',
    },
    checkedAt: CHECKED,
  },
};
