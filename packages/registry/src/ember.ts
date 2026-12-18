/**
 * Ember vaults we list, by `${chainId}:${vault address}` (EVM addresses lowercase, Sui object ids
 * as Sui gives them). Which EVM vaults exist is read on chain (the indexer's `ember-discovery`
 * pipeline scans VaultCreated logs on Ethereum, Monad and Base; Sui vaults are the ones Ember's
 * package announced). This list adds what the chain does not hold: the receipt symbol that ties a
 * vault's deployments on several chains together (our page slug is ember-<symbol>), the display
 * name Ember's app uses (the contract's name() reads "Ember Zodiac Treasury Plus" where the app
 * says "Zodiac Treasury Plus") and the managers.
 *
 * Seeded from Ember's vault list (vaults.api.prod.ember.so/api/v2/vaults, the snapshot of
 * 2026-12-18): the 19 vaults over $100K on their 27 deployments. A vault found on chain but not
 * here is listed only while Ember's API lists it, under the contract's name() and the API's
 * managers; one the API does not list is recorded in the snapshot (`discovery.notInApi`), not
 * shown.
 */
export interface EmberListing {
  /** Receipt symbol, the same on every chain of the vault. */
  symbol: string;
  name: string;
  managers: string[];
}

export const EMBER_VAULTS: Readonly<Record<string, EmberListing>> = {
  '143:0x9d753059f0abdd90b197f3be9d3cbc49bc01d31a': {
    symbol: 'eTPLUS',
    name: 'Zodiac Treasury Plus',
    managers: ['Epoch Digital'],
  },
  '1:0x518d3fb6804b2be9641f5712cff8c0f2b5f86afc': {
    symbol: 'eTPLUS',
    name: 'Zodiac Treasury Plus',
    managers: ['Epoch Digital'],
  },
  '1:0xbfda6fb6e61bdeb2a2ce3befebbd4939d0d828aa': {
    symbol: 'oneUSD',
    name: 'Enigma ONE USD',
    managers: ['Tulipa Capital', 'Hilbert'],
  },
  '1:0xbf3dcdf17f7f387d24a07dc78529f4eff3b4ad52': {
    symbol: 'ENGI',
    name: 'Next Gen. Infrastructure',
    managers: ['Asseto'],
  },
  '784:0xa3b66debf56687e8bf6a035cc733bd5b81739018de0e42d4f97ea7568651ae66': {
    symbol: 'ATMC',
    name: 'Ember Atomic',
    managers: ['Ember'],
  },
  '1:0x43df1df9045443f24394ed79a5ed80d55c582f0c': {
    symbol: 'ATMC',
    name: 'Ember Atomic',
    managers: ['Ember'],
  },
  '1:0xbc5d3722376d44f3bc316c6ea61c9bd553be8cbe': {
    symbol: 'PPLUS',
    name: 'Bitwise Premium+ RWA',
    managers: ['Bitwise'],
  },
  '784:0x33b41edcd060eea264f7c37417ec2891ea12fcbc8b4c8d15d0d5d9ecc917ea53': {
    symbol: 'PPLUS',
    name: 'Bitwise Premium+ RWA',
    managers: ['Bitwise'],
  },
  '8453:0x9c2dcdbdb3f0a0f628d1112bbcabd9ae75353df3': {
    symbol: 'hBTC',
    name: 'Syntetika Enigma BTC',
    managers: ['Tulipa Capital', 'Hilbert'],
  },
  '1:0x9f00c771253fb8d231c08b8d57390a989d48c938': {
    symbol: 'hLEND',
    name: 'Hilbert Overcollateralized Lending',
    managers: ['Hilbert'],
  },
  '8453:0xf93a8e3a5dc9ffef0d091c3539b0cfc753947637': {
    symbol: 'hLEND',
    name: 'Hilbert Overcollateralized Lending',
    managers: ['Hilbert'],
  },
  '1:0xaa1d6fa2bc21d5518dcbb0fa37e07b44c9899d26': {
    symbol: 'tulPRWA',
    name: 'Tulipa Multi-Asset RWA',
    managers: ['Tulipa Capital'],
  },
  '1672:0xbae9272f71db2dc9d053e3c6c4840df65ae6aec5': {
    symbol: 'tulPRWA',
    name: 'Tulipa Multi-Asset RWA',
    managers: ['Tulipa Capital'],
  },
  '1:0x953972ea0c1703c58f09fb6fd2477fdcf0fee074': {
    symbol: 'eY10K',
    name: 'Y10K Capital USD',
    managers: ['Y10K Capital', 'RockawayX'],
  },
  '784:0x0779d2a4e1a6d3412982404cfe5567aac8cea229f17622c7b72d198b22a22e37': {
    symbol: 'eEARN',
    name: 'Ember Earn',
    managers: ['Ember'],
  },
  '1:0x9be9294722f8aad37b11a9792be2c782182cafa2': {
    symbol: 'eEARN',
    name: 'Ember Earn',
    managers: ['Ember'],
  },
  '1672:0xe47e9ba4ea2320a6ed87246d02fd5c38485ed7d1': {
    symbol: 'pALPHA',
    name: 'Pharos Alpha',
    managers: ['Axil'],
  },
  '1:0xc3aacb558afb635307b66fdb405188138576fc4c': {
    symbol: 'pALPHA',
    name: 'Pharos Alpha',
    managers: ['Axil'],
  },
  '784:0x6013f760aa089ef027e9b92f7c09edf5fef73ef6b48fc5ecd8af62a4ef2db3d8': {
    symbol: 'mrcUSD',
    name: 'R25 Treasury',
    managers: ['Ember', 'R25'],
  },
  '784:0xb3ccbc12cd633d3a8da0cf97a4d89f771a9bd8c0cd8ce321de13edc11cfb3e1c': {
    symbol: 'vBTCvc',
    name: 'Vishwa BTC Vault',
    managers: ['Vishwa'],
  },
  '784:0x4a0722fe7d134b28fbd4092cc04ffe18c77c3829ab9da53db7f9b131d662e70d': {
    symbol: 'eRIVER',
    name: 'Ember Concentrated Liquidity',
    managers: ['Ember'],
  },
  '1:0xf3190a3ecc109f88e7947b849b281918c798a0c4': {
    symbol: 'eTHIRD',
    name: 'Ember Third Eye',
    managers: ['Third Eye'],
  },
  '784:0xeadfc1a6ea4915501506945aba6c2acc37c04136a784bafd6ff823a93ef3434a': {
    symbol: 'eTHIRD',
    name: 'Ember Third Eye',
    managers: ['Third Eye'],
  },
  '784:0xf8d500875677345b6c0110ee8a48abc7c4974ca697df71eefd229827565168d0': {
    symbol: 'eBLUE',
    name: 'Bluefin Vault',
    managers: ['Bluefin'],
  },
  '784:0xfaf4d0ec9b76147c926c0c8b2aba39ea21ec991500c1e3e53b60d447b0e5f655': {
    symbol: 'eSUI',
    name: 'Ember Sui',
    managers: ['Ember'],
  },
  '784:0x94c2826b24e44f710c5f80e3ed7ce898258d7008e3a643c894d90d276924d4b9': {
    symbol: 'egUSDC',
    name: 'Ember USD Metavault',
    managers: ['Ember'],
  },
  '784:0x1fdbd27ba90a7a5385185e3e0b76477202f2cadb0e4343163288c5625e7c5505': {
    symbol: 'eBASIS',
    name: 'Ember Basis',
    managers: ['Ember'],
  },
};
