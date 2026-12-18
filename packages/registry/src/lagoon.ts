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

/**
 * Vaults Lagoon's factories created that Lagoon's app does not show, at or above the listing floor
 * on 2026-12-18, by `${chainId}:${address}`: why each is left out (with the contract's name). These
 * 57 kept the list the same as Lagoon's (48 vaults on the chains we read). Every other discovered
 * vault at or above the floor is listed, so a vault created after that day shows up on its own.
 */
export const LAGOON_UNLISTED: Readonly<Record<string, string>> = {
  '1:0x02bdd2c4fa030b97062c663f1b7eaddd7e6f3d36': "Not shown in Lagoon's app (Pro Vault)",
  '1:0x06940f2a8db4d579eebbc03f8dfa2abf46d64a41':
    "Not shown in Lagoon's app (Odyssey Stablecoins Systematic)",
  '1:0x08d7eef35f3e317001fe12c19a32f93307b008b4': "Not shown in Lagoon's app (Moon Digital AM ETH)",
  '1:0x14b8de97d078cabf38ba3d0b7e067618f0e8ab7d':
    "Not shown in Lagoon's app (Mt Pelerin x Montaigne - Strategy pool)",
  '1:0x16b85563902556d205f5c2b4485df3d26b153f96': "Not shown in Lagoon's app (Gami D1)",
  '1:0x175ea882b492c9b7a6d5852fe9da560dc7af1c72': "Not shown in Lagoon's app (pyUSDC)",
  '1:0x1f94da1e2ce984c067b4a24e97dc0a5042a95742':
    "Not shown in Lagoon's app (Odyssey Lst Systematic)",
  '1:0x22f99228f3ba7cfc7189ddf14366970fe0cef0cb': "Not shown in Lagoon's app (TowerBridge)",
  '1:0x23b27310451f2754de34d9c04aa24e8be367124a': "Not shown in Lagoon's app (UEB3)",
  '1:0x2735a2b75261a52e5bae866c16f843d049f96906': "Not shown in Lagoon's app (EUR Carry 73)",
  '1:0x29bac08f328f03d7ab36b8ba7aed48153d3afe5c': "Not shown in Lagoon's app (ismartDCA)",
  '1:0x2f945864126c6ba1dcadcb97ad114c9ef94f1379': "Not shown in Lagoon's app (Moon Digital AM BTC)",
  '1:0x3606d5000d732c0266f0fdf1765928d24675d6bc': "Not shown in Lagoon's app (USD Prime 73)",
  '1:0x391c3b697d0a41934fcb311bf050eb372ab5c9fd': "Not shown in Lagoon's app (AlphaBerry USDT)",
  '1:0x3be67ba2d3fec744d1d2b5d564c83f57372578e4': "Not shown in Lagoon's app (AltaETF)",
  '1:0x414070fb9e64fd69160d75da57e75ba11f9f605a': "Not shown in Lagoon's app (Gami WBTC)",
  '1:0x47491305479635357df29fe0cb6f1af10e51d4da': "Not shown in Lagoon's app (USDC High Yield)",
  '1:0x66dcb62da5430d800a1c807822c25be17138fda8': "Not shown in Lagoon's app (Unity Trust)",
  '1:0x6c8dc1bf9b5945543bcb046b1e6ab258e57b33d2': "Not shown in Lagoon's app (esmartBTC)",
  '1:0x71652d4898de9a7dd35e472a5fe4577ec69d82f2': "Not shown in Lagoon's app (Trinity Trust)",
  '1:0x8e58388e11edda9a4ae40181f44763c1cfdd5355': "Not shown in Lagoon's app (Syntropia USDC #2)",
  '1:0x9717dd3088196ed31b10b4579760354ab64044de': "Not shown in Lagoon's app (Odyssey ETH)",
  '1:0x9a4f91ce55fb9ceab0205a3f817e3b700df2925e': "Not shown in Lagoon's app (Der BTC)",
  '1:0x9e0db8f43bb91e2148b0db920e21370525cf3aab': "Not shown in Lagoon's app (Boosted Vault)",
  '1:0x9fdbaaa76194d56e49cade12c1f216f47d2b865e': "Not shown in Lagoon's app (Block4Block)",
  '1:0xa00f63e85b3d242568a9edecb48f5e2cf879b07b':
    "Not shown in Lagoon's app (Moon Digital AM USDC)",
  '1:0xa5ae405242f42c47996a0c6857ff10a77f9bdee6': "Not shown in Lagoon's app (Balanced Vault)",
  '1:0xa5e5f6df9983aa1fc426c0dc485488f283c9d4a8': "Not shown in Lagoon's app (Der ETH)",
  '1:0xa65bb6b69427fc3bc00d3479e358efd9c60cdc4b': "Not shown in Lagoon's app (gsmartDCA)",
  '1:0xa96bc6e084aad6976d25df9431525ed2c4d3cae4':
    "Not shown in Lagoon's app (Syntropia <> Resupply)",
  '1:0xae63072cecde5198245e00ca1bc34b4810f3b2c0': "Not shown in Lagoon's app (Odyssey BTC)",
  '1:0xb1e65871a38a483eee9436791ac016ddce3ae4ad': "Not shown in Lagoon's app (Evergreen.001)",
  '1:0xb993c32f578e5156369330787cf8c8fe033bf40e': "Not shown in Lagoon's app (Noon STS USDC)",
  '1:0xba6cfe8a9d199cd7f3e50114c4e4ec66f2d52c87': "Not shown in Lagoon's app (Der base USDC)",
  '1:0xbc61b1398d2eefa0bc5c3e34511d67606551a6bf': "Not shown in Lagoon's app (Odyssey EURC)",
  '1:0xbe4e5fc9f717ab9d235dd10704350ff42b1c2f71': "Not shown in Lagoon's app (ffsmartDCA)",
  '1:0xc9d3a8bc280b8f6c3fe701daef2a2e4b827414e3':
    "Not shown in Lagoon's app (USD Delta Neutral 73)",
  '1:0xcb58582b0d52ce5feecb06ba9ce66598b0d57886': "Not shown in Lagoon's app (Strada USDC)",
  '1:0xccae58287955fb468f8a7c8b345a976cf6e12e6e': "Not shown in Lagoon's app (CCM Hedged ETH)",
  '1:0xcda323c2df692d989b24ba51d0acca924cf9a344': "Not shown in Lagoon's app (Stable Vault)",
  '1:0xd167e1362d97f5ca0cb87b2e08c1fb231f574c52': "Not shown in Lagoon's app (Odyssey USDC)",
  '1:0xe5185818dc3c7deb3327fa7f594026e66cfbaae7': "Not shown in Lagoon's app (Flint EUR)",
  '1:0xe8d5496700238f1ced60ad03d40f5ab88a465344': "Not shown in Lagoon's app (USD Prime 73)",
  '1:0xec5dfbb37bf296980d15086b6edfbd12d2836e50': "Not shown in Lagoon's app (Der EURC)",
  '1:0xeee210457620c065a23ead4ade27d54234d2d43e': "Not shown in Lagoon's app (fsmartDCA)",
  '1:0xef39d77c7fb6224ac974c5fa4e3151a6c6ce9594': "Not shown in Lagoon's app (Muchacho USDC)",
  '1:0xf02bdac59ca77e9899ad68ef5a5f2af8bff49fd8': "Not shown in Lagoon's app (Delta Neutral)",
  '1:0xf10801bcc3deaf467fb8b3dbb7430111822e6dab': "Not shown in Lagoon's app (Der USDC)",
  '1:0xfd104766499a3ff60ea85b5c6015ba9e32b8c891':
    "Not shown in Lagoon's app (Odyssey Stablecoins Discretionary)",
  '42161:0x1723cb57af58efb35a013870c90fcc3d60174a4e': "Not shown in Lagoon's app (Angmar Capital)",
  '42161:0x28d6ca1fb1559ebe3023d668979aad1d477f0777': "Not shown in Lagoon's app (Working USDC)",
  '42161:0x307139c61d3f884def18c8dc1676eb88e1ed7839': "Not shown in Lagoon's app (USDC Yield)",
  '42161:0x57587aee66d70d99024b02919901cfe552f5a0d4':
    "Not shown in Lagoon's app (Dynamic Alpha Sentiment 2X)",
  '42161:0x7f14715bc12214f1ff26a6863334e7c8b644f4f7':
    "Not shown in Lagoon's app (TID Capital Perp Market Maker)",
  '42161:0xc047d64dafe9e6ac76508835c17c6719f9278c1c':
    "Not shown in Lagoon's app (Dynamic Alpha Fundamental 2X)",
  '42161:0xc55c9be465a44717062669d9ebef4a7785cfc2a3':
    "Not shown in Lagoon's app (DAMM Stablecoin Fund)",
  '42161:0xfc47d601f205ef6b73ed5e03d5fef69617b085ba': "Not shown in Lagoon's app (Ultimatum)",
};
