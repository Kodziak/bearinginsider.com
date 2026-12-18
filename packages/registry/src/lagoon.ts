/**
 * Lagoon vaults: the display facts Lagoon's app shows that no contract holds, keyed by
 * `${chainId}:${vault address}` (lowercase). The vault list itself is discovered on-chain
 * (packages/core/src/vault-discovery.ts); this file gives each vault its curator, Lagoon's
 * strategy category, the asset class and the display name.
 *
 * Mapped on 2026-12-18 from the last snapshot of Lagoon's app API (app.lagoon.finance/api/vaults),
 * the 48 vaults it showed on the chains we read. A vault discovered later has none of these: it is
 * listed with its contract name, no curator and no category until an entry is added here.
 */

export interface LagoonCurator {
  name: string;
  url: string | null;
}

/** Curators by Lagoon's own curator id. */
export const LAGOON_CURATORS: Readonly<Record<string, LagoonCurator>> = {
  '1212-capital': { name: '1212 Capital', url: 'https://www.1212.capital/' },
  '9summits': { name: '9Summits', url: 'https://9summits.io' },
  alchemix: { name: 'Alchemix', url: 'https://alchemix.fi/' },
  ammalgam: { name: 'Ammalgam', url: 'https://ammalgam.xyz/' },
  dacm: { name: 'DACM', url: 'https://dacm.io' },
  'damm-capital': { name: 'DAMM Capital', url: 'https://dammcap.finance/' },
  'ellen-capital': { name: 'Ellen Capital', url: 'https://www.ellen.capital' },
  everything: { name: 'Everything', url: 'https://everything.inc/' },
  'gami-capital': { name: 'Gami', url: 'https://gamilabs.io/' },
  hemi: { name: 'Hemi', url: 'https://hemi.xyz/' },
  'hub-capital': { name: 'Hub Capital', url: null },
  'mt-pelerin': { name: 'Mt Pelerin', url: 'https://www.mtpelerin.com' },
  murmurr: { name: 'Murmurr', url: 'https://murmurr.xyz/' },
  'rho-labs': { name: 'Rho X', url: 'https://www.rho.trading' },
  'sigma-labs': { name: 'σ-Labs', url: 'https://www.sigmalabs.fi' },
  syntropia: { name: 'Syntropia', url: 'https://syntropia.ai/' },
  'tulipa-capital': { name: 'Tulipa Capital', url: 'https://tulipa.capital' },
  volta90: { name: 'VOLTA90', url: 'https://volta90.trade/' },
};

export interface LagoonVaultEntry {
  /** Lagoon's display name (several contracts carry an older or working name, e.g. "Sandbox"). */
  name: string;
  /** Lagoon curator ids, in Lagoon's order. */
  curators: string[];
  /** Lagoon's strategy category (key and label), null when Lagoon gives none. */
  category: { key: string; label: string } | null;
  /** Lagoon's asset class of the deposit asset (usd, eth, btc, eur). */
  assetClass: string | null;
}

export const LAGOON_VAULTS: Readonly<Record<string, LagoonVaultEntry>> = {
  '1:0x936facdf10c8c36294e7b9d28345255539d81bc7': {
    name: 'RockSolid rETH Vault',
    curators: ['tulipa-capital'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'eth',
  },
  '1:0xd17049ed25d8f99fe3bfd10cef2263da9995cfd8': {
    name: 'Syntropia USDC',
    curators: ['syntropia'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'usd',
  },
  '1:0xdae854d0896ad2fee335689a3f7b4a95fd1a3e46': {
    name: 'Gami USDC',
    curators: ['gami-capital'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'usd',
  },
  '1:0xce0b790ae0d8cf91e01f3fb69025e14569b574f3': {
    name: 'Tulipa USDC',
    curators: ['tulipa-capital'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'usd',
  },
  '1:0x9ff1883ec71d6f6990cb50575cce8ee83f9b8fed': {
    name: 'Gami USDC High Yield',
    curators: ['gami-capital'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'usd',
  },
  '1:0xfab0f56c28e3f874b15922b213e696f37b670916': {
    name: 'Coinshift USPC Prime',
    curators: ['gami-capital'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'usd',
  },
  '1:0xb09f761cb13baca8ec087ac476647361b6314f98': {
    name: 'Flagship cbBTC',
    curators: ['tulipa-capital', '9summits'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'btc',
  },
  '1:0xf02030ab0d7385ce4cc2f7f64b7b44430fb44c89': {
    name: 'Cross-chain USDC Lending',
    curators: ['sigma-labs', 'ellen-capital'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'usd',
  },
  '1:0x03d1ec0d01b659b89a87eabb56e4af5cb6e14bfc': {
    name: '9Summits Flagship USDC',
    curators: ['9summits'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'usd',
  },
  '1:0x07ed467acd4ffd13023046968b0859781cb90d9b': {
    name: '9Summits Flagship ETH',
    curators: ['9summits'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'eth',
  },
  '1:0x3c63f3ce75dc83735745cf4e86b63414d95ee355': {
    name: 'DAMM Ethereum Fund',
    curators: ['damm-capital'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'eth',
  },
  '1:0xc35ce0c1acfc448d18ddacbf641b09f2a18e1958': {
    name: '1212.Alpha',
    curators: ['1212-capital'],
    category: { key: 'directional', label: 'Directional' },
    assetClass: 'usd',
  },
  '1:0xbb30c3b6046debcbe941281218d18dec8ecebeb5': {
    name: '1212.Stable',
    curators: ['1212-capital'],
    category: { key: 'diversified', label: 'Diversified' },
    assetClass: 'usd',
  },
  '42161:0xe5d6eb448ac5a762c1ebe8cd1692b9cd08025176': {
    name: 'DAMM Stablecoin Fund',
    curators: ['damm-capital'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'usd',
  },
  '1:0x7ededf832b5c9d8afa8f7365936100581a6db756': {
    name: 'DAMM Bitcoin Fund',
    curators: ['damm-capital'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'btc',
  },
  '1:0x1b2cb79a4564206f53ba80b4d780f251b4ae6765': {
    name: 'Syntropia USDC Core',
    curators: ['syntropia'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'usd',
  },
  '1:0x5f9efcc03b95609346798596494cf9dbaf176312': {
    name: 'Flint EUR',
    curators: ['9summits'],
    category: { key: 'fixed_income', label: 'Fixed Income' },
    assetClass: 'eur',
  },
  '1:0x01f461a0bbb218bc1943aa027c5bbc424391e541': {
    name: 'DeltaUSD HyperLiquid USDN Funding Arb',
    curators: ['everything'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'usd',
  },
  '1:0x9c414834a4a85aa15ec461edcd8cc9dd8ec979b9': {
    name: 'DAMM BTC Algo Fund',
    curators: ['damm-capital'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'btc',
  },
  '1:0xca790385506b790554571cbc9da73f0130cdcfd5': {
    name: 'Hub Capital USDC vault',
    curators: ['hub-capital'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'usd',
  },
  '1:0xd0c4c9386f7509c44987f43136be7d4349ccddc9': {
    name: '9Summits Flagship EURC',
    curators: ['9summits'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'eur',
  },
  '1:0x28663161f9fa2963eb6102b88a741e195e974df6': {
    name: 'Mt Pelerin – USD strategy pool',
    curators: ['mt-pelerin'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'usd',
  },
  '1:0x8595f5ee036e1f7c4f3ca66327ba5f38c21cb7fb': {
    name: 'Stablecoin Market Making',
    curators: ['sigma-labs', 'ellen-capital'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'usd',
  },
  '1:0xe6f4bc20f08125818baaac57e6f398ffadcb8d28': {
    name: 'DAMM ETH Algo Fund',
    curators: ['damm-capital'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'eth',
  },
  '1:0x09252d2c4afca9b1479efdd39faa53de9ff23114': {
    name: 'Coinshift USPC High Yield',
    curators: ['gami-capital'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'usd',
  },
  '1:0x2746f31096f23670caf4043f8b30d8d02405a257': {
    name: 'stETH Redemption Carry',
    curators: ['sigma-labs', 'ellen-capital'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'eth',
  },
  '42161:0x018282d5b510f00dcacb8f4a81c3901d2fc9da51': {
    name: 'DACM LIT Strategy',
    curators: ['dacm'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'usd',
  },
  '1:0x6fd4a2bd1e879803a0e083360dddf764d0bbd2df': {
    name: 'Mt Pelerin – USD Funding Strategies',
    curators: ['mt-pelerin'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'usd',
  },
  '1:0x60a2612996ddfb1aa1c53e7bfbf179ccc1fcd734': {
    name: 'CEX Automated Funding Rate Arbitrage',
    curators: ['everything'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'btc',
  },
  '1:0xb118de4917f4bac5c3a453ea8de915a7cd84891c': {
    name: 'Mt Pelerin – ETH strategy pool',
    curators: ['mt-pelerin'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'eth',
  },
  '1:0x4cb280e63251b9ab24a54def74bf5995d82ff398': {
    name: 'Rho X Liquidity Provider',
    curators: ['rho-labs'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'usd',
  },
  '1:0xd2386d8413c2ec4a761901da14c74a98ebe5054b': {
    name: 'Flint USD',
    curators: ['9summits'],
    category: null,
    assetClass: 'usd',
  },
  '1:0xbb211be8664128e30c6adcd5998eca9592be272f': {
    name: 'Ammalgam WETH Vault',
    curators: ['ammalgam'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'eth',
  },
  '1:0x8df3deba711ae4a9af16cbca5e4fbb1402f036d5': {
    name: 'Syntropia Boosted',
    curators: ['syntropia'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'usd',
  },
  '1:0x6a39fe461278376f61acbbb6759550e24a78a7b2': {
    name: '9Summits Short Duration Institutional Credit — Powered by Rekord',
    curators: ['9summits'],
    category: { key: 'private_credit', label: 'Private Credit' },
    assetClass: 'usd',
  },
  '1:0x56105f694e9549cebd0d509f1de71b22abe8f1d8': {
    name: 'DeltaETH HyperLiquid USDN EVERYTHING Funding Arb',
    curators: ['everything'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'eth',
  },
  '1:0x7d2c2f54792ad72cb834d298f542145b06b703cb': {
    name: 'Murmurr USDC One',
    curators: ['murmurr'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'usd',
  },
  '1:0x4ef75e307f7edbf0462c679192c1ff7e911c389a': {
    name: 'f(x) Protocol - Leveraged ecosystem vault',
    curators: ['9summits'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'usd',
  },
  '1:0xdcd0f5ab30856f28385f641580bbd85f88349124': {
    name: 'Autonomous Liquidity USD',
    curators: [],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'usd',
  },
  '1:0x2031eceec018549a2c729cacd6c0bfc4be2524ed': {
    name: 'Gami ETH',
    curators: ['gami-capital'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'eth',
  },
  '1:0xbc6a48b30405cc1660627d8dfb3872505f14bca0': {
    name: 'Mt Pelerin – BTC strategy pool',
    curators: ['mt-pelerin'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'btc',
  },
  '1:0x6abf7b760a40c4f015803cba3cd8b430e41fba7f': {
    name: 'Mt Pelerin – HL Carry Strategies',
    curators: ['mt-pelerin'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'usd',
  },
  '1:0xab122081cbe59388f96e320dae77468f64512232': {
    name: 'Mt Pelerin – USD f(x) Strategies',
    curators: ['mt-pelerin'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'usd',
  },
  '1:0x8417430a31851ae0a36a854394227c5d86be8fc9': {
    name: 'Ammalgam USDC Vault',
    curators: ['ammalgam'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'usd',
  },
  '1:0xa6e8d7871153d030c918a0ca5d33f90779967484': {
    name: 'Alchemix Ecosystem ETH vault',
    curators: ['alchemix'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'eth',
  },
  '1:0x7a12d4b719f5aa479ecd60defed909fb2a37e428': {
    name: 'RockSolid Looped ETH Vault',
    curators: ['tulipa-capital'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'eth',
  },
  '1:0x2a676c2744421b4fae65ce86b47adacb620047d4': {
    name: 'Gami hemiBTC',
    curators: ['gami-capital', 'hemi'],
    category: { key: 'market_neutral_crypto', label: 'Market neutral crypto' },
    assetClass: 'btc',
  },
  '1:0x401550bc1ce4fb0ffdd86015f49142bbaad29ad8': {
    name: 'VOLTA90 MULTI ASSET STRATEGY',
    curators: ['volta90'],
    category: { key: 'directional', label: 'Directional' },
    assetClass: 'usd',
  },
};
