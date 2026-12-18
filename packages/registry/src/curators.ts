/**
 * One curator registry. Providers name the same firm differently ("Steakhouse Financial" on
 * Morpho, "Steakhouse" in a Kamino vault name, "Re7 Labs" in Midas notes), so every provider's
 * curator field is resolved through here to one id and one display name.
 *
 * - `name` is the display name, the one the provider's own API uses where it has one (Morpho
 *   /v0/curators, Lagoon, Euler labels, Accountable company_name, Midas "managed by").
 * - `url` is only set where a provider's API gives it (Lagoon and Euler curator objects, checked
 *   2026-12-07). Morpho and Accountable give none, so none is stored: never guessed.
 * - `aliases` are other spellings seen in provider data or in vault names.
 */
export interface Curator {
  id: string;
  name: string;
  aliases?: string[];
  url?: string;
}

export const CURATORS: Curator[] = [
  { id: 'nysa', name: 'Nysa', url: 'https://nysa.finance/' },
  // Morpho /v0/curators (verified curators)
  { id: 'sentora', name: 'Sentora' },
  {
    id: 'steakhouse-financial',
    name: 'Steakhouse Financial',
    aliases: ['Steakhouse'],
  },
  { id: 'sparkdao', name: 'SparkDAO', aliases: ['Spark'] },
  { id: 'gauntlet', name: 'Gauntlet' },
  { id: 'rockawayx', name: 'RockawayX' },
  { id: 'armitage', name: 'Armitage by Wintermute', aliases: ['Armitage'] },
  { id: 'kpk', name: 'KPK' },
  { id: 'hyperithm', name: 'Hyperithm', url: 'https://www.hyperithm.com/' },
  { id: 'sky-money', name: 'Sky Money' },
  { id: 'galaxy', name: 'Galaxy Curation', aliases: ['Galaxy'] },
  { id: 'august-digital', name: 'August Digital' },
  { id: 'eco-vaults-shf', name: 'Waterline' },
  {
    id: 'clearstar',
    name: 'Clearstar',
    aliases: ['Clearstar Labs'],
    url: 'https://www.clearstar.xyz/',
  },
  { id: 'hakutora', name: 'Hakutora' },
  { id: 'flowdesk', name: 'Flowdesk' },
  { id: 'damm-capital', name: 'DAMM Capital', url: 'https://dammcap.finance/' },
  { id: 'api3', name: 'Api3' },
  { id: 'keyrock', name: 'Keyrock' },
  { id: 're7-labs', name: 'RE7 Labs', aliases: ['Re7 Labs', 'Re7'] },
  { id: 'yearn', name: 'Yearn' },
  { id: 'sharpbyte', name: 'SharpByte' },
  { id: 'presto', name: 'Presto' },
  { id: 'mev-capital', name: 'MEV Capital' },
  { id: 'stake-dao', name: 'CrossWorlds (by Stake DAO)' },
  { id: 'bitwise', name: 'Bitwise' },
  { id: '9summits', name: '9Summits', url: 'https://9summits.io' },
  { id: 'singularv', name: 'SingularV' },
  { id: 're-xyz', name: 'Re' },
  { id: 'flowmark', name: 'Flowmark' },
  { id: 'ultrayield', name: 'UltraYield' },
  { id: 'touchstone', name: 'Touchstone' },
  { id: 'unified-labs', name: 'Unified Labs' },
  { id: 'dialectic', name: 'Dialectic Meccanico' },
  { id: 'feather', name: 'Feather' },
  // Lagoon curators (GET https://app.lagoon.finance/api/vaults)
  { id: 'tulipa-capital', name: 'Tulipa Capital', url: 'https://tulipa.capital' },
  { id: 'syntropia', name: 'Syntropia', url: 'https://syntropia.ai/' },
  {
    id: 'gami-capital',
    name: 'Gami',
    aliases: ['Gami Capital', 'Gami Labs'],
    url: 'https://gamilabs.io/',
  },
  { id: '1212-capital', name: '1212 Capital', url: 'https://www.1212.capital/' },
  { id: 'sigma-labs', name: 'σ-Labs', url: 'https://www.sigmalabs.fi' },
  { id: 'ellen-capital', name: 'Ellen Capital', url: 'https://www.ellen.capital' },
  { id: 'everything', name: 'Everything', url: 'https://everything.inc/' },
  { id: 'hub-capital', name: 'Hub Capital' },
  { id: 'mt-pelerin', name: 'Mt Pelerin', url: 'https://www.mtpelerin.com' },
  { id: 'dacm', name: 'DACM', url: 'https://dacm.io' },
  { id: 'rho-labs', name: 'Rho X', url: 'https://www.rho.trading' },
  { id: 'ammalgam', name: 'Ammalgam', url: 'https://ammalgam.xyz/' },
  { id: 'murmurr', name: 'Murmurr', url: 'https://murmurr.xyz/' },
  { id: 'alchemix', name: 'Alchemix', url: 'https://alchemix.fi/' },
  { id: 'hemi', name: 'Hemi', url: 'https://hemi.xyz/' },
  { id: 'volta90', name: 'VOLTA90', url: 'https://volta90.trade/' },
  { id: 'zharta-finance', name: 'Zharta Finance', url: 'https://zharta.io' },
  // Euler labels entities (GET https://v3.euler.finance/v3/labels/entities)
  { id: 'alphagrowth', name: 'AlphaGrowth', url: 'https://alphagrowth.io/' },
  { id: 'k3-capital', name: 'K3 Capital', url: 'https://k3.capital/' },
  { id: 'valos', name: 'Valos', url: 'https://valos.io' },
  // Accountable company_name (GET https://yield.accountable.capital API)
  { id: 'drakewell', name: 'Drakewell' },
  { id: 'morini-capital', name: 'Morini Capital' },
  { id: 'salt-markets', name: 'Salt Markets' },
  { id: 'noon', name: 'Noon' },
  { id: 'vectis-finance', name: 'Vectis Finance' },
  { id: 'spice', name: 'SPICE' },
  { id: 'yuzu-money', name: 'Yuzu Money' },
  { id: 'ouroboros-capital', name: 'Ouroboros Capital' },
  { id: 'jpeg-trading', name: 'JPEG Trading' },
  { id: 'cassa', name: 'Cassa' },
  { id: 'neutral-trade', name: 'Neutral Trade' },
  { id: 'aegis', name: 'Aegis' },
  { id: 'bima-labs', name: 'Bima Labs' },
  // Upshift strategists (hardcoded_strategists[].strategist_name in GET https://api.upshift.finance/v1/tokenized_vaults,
  // checked 2026-12-07). Sentora, RockawayX, K3 Capital, SharpByte, UltraYield, Clearstar and Gami
  // are above; "Clearstar Labs" and "Gami Labs" are aliases of those. SparkDex is a DEX, not
  // SparkDAO, and "August" is not merged with August Digital: the API does not say they are one.
  { id: 'gamma-research', name: 'Gamma Research' },
  { id: 'nemo', name: 'NEMO' },
  { id: 'axis', name: 'Axis' },
  { id: 'nerona', name: 'Nerona' },
  { id: 'monarq', name: 'Monarq' },
  { id: 'y10k-capital', name: 'Y10K Capital' },
  { id: 'sparkdex', name: 'SparkDex' },
  { id: 'august', name: 'August' },
  // Ember vault managers (managers[].name in GET https://vaults.api.prod.ember.so/api/v2/vaults,
  // checked 2026-12-16). Bitwise, Tulipa Capital, RockawayX and Y10K Capital are above.
  { id: 'ember', name: 'Ember' },
  { id: 'hilbert', name: 'Hilbert' },
  { id: 'axil', name: 'Axil' },
  { id: 'r25', name: 'R25' },
  { id: 'vishwa', name: 'Vishwa' },
  { id: 'asseto', name: 'Asseto' },
  { id: 'epoch-digital', name: 'Epoch Digital' },
  { id: 'third-eye', name: 'Third Eye' },
  { id: 'bluefin', name: 'Bluefin' },
  // Pareto curators (live-vaults page of docs.pareto.credit, checked 2026-12-16). M1 Capital is below.
  { id: 'pareto', name: 'Pareto' },
  { id: 'm11-credit', name: 'M11 Credit' },
  { id: 'northbridge', name: 'NorthBridge' },
  // Midas "managed by" (marketplace API manager names)
  { id: 'superstate', name: 'Superstate' },
  { id: 'blackrock', name: 'Blackrock', aliases: ['BlackRock'] },
  { id: 'edge-capital', name: 'Edge Capital' },
  { id: 'fasanara', name: 'Fasanara' },
  { id: 'apollo-crypto', name: 'Apollo Crypto' },
  { id: 'm1-capital', name: 'M1 Capital' },
  { id: 'plasma', name: 'Plasma' },
  { id: 'farm-capital', name: 'Farm Capital' },
  { id: 'wellington-management', name: 'Wellington Management' },
  // Issuers that run their own products (no separate curator named)
  { id: 'atoma', name: 'Atoma' },
  { id: 'avant', name: 'Avant' },
];

/** Lowercase letters and digits only, so "RE7 Labs", "Re7 labs" and "re7-labs" compare equal. */
const norm = (s: string) =>
  s
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');

const BY_ID = new Map(CURATORS.map((c) => [c.id, c]));
const BY_KEY = new Map<string, Curator>();
for (const c of CURATORS) {
  for (const k of [c.id, c.name, ...(c.aliases ?? [])]) BY_KEY.set(norm(k), c);
}

export const curatorById = (id: string): Curator | undefined => BY_ID.get(id);

/**
 * A provider's curator string to the registry entry. A name not in the registry is kept as its
 * own curator (id from the name), so nothing is dropped and nothing is guessed.
 */
export function resolveCurator(raw: string): Curator {
  const name = raw.trim();
  return BY_KEY.get(norm(name)) ?? { id: norm(name) || name, name };
}

/** Every curator whose name or alias starts the text, token by token ("Steakhouse USDC" is Steakhouse). */
function leadingCurator(text: string): Curator | null {
  const tokens = text
    .normalize('NFKD')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  let best: { c: Curator; len: number } | null = null;
  for (const c of CURATORS) {
    for (const k of [c.name, ...(c.aliases ?? [])]) {
      const kt = k
        .normalize('NFKD')
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean);
      if (kt.length === 0 || kt.length > tokens.length) continue;
      if (kt.every((t, i) => t === tokens[i]) && (!best || kt.length > best.len))
        best = { c, len: kt.length };
    }
  }
  return best?.c ?? null;
}

/**
 * Registry curators a vault name states. "A x B" names credit each side that is a registry
 * curator ("Sentora x Spark RLUSD": Sentora and SparkDAO). A name with no " x " counts only when
 * `leading` is set, where the vault name starts with the curator ("Sentora PYUSD" on Kamino, which
 * gives no curator field). Sides that are not registry curators are skipped, never invented.
 */
export function curatorsInName(name: string, opts: { leading?: boolean } = {}): Curator[] {
  const parts = name.split(/\s+x\s+/i);
  const found =
    parts.length > 1 ? parts.map(leadingCurator) : opts.leading ? [leadingCurator(name)] : [];
  return found.filter((c): c is Curator => c !== null);
}

/** Distinct by id, keeping the first occurrence. */
export function uniqueCurators(list: Curator[]): Curator[] {
  const seen = new Set<string>();
  return list.filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)));
}

/**
 * Morpho vault curator addresses, by curator id: `${chainId}:${lowercase address}`. A Morpho vault
 * is credited to the curator its curator() address belongs to, or its owner() when curator() is the
 * zero address (MetaMorpho vaults nobody curates).
 *
 * Built 2026-12-18 from the last Morpho Read API vault list (2026-12-04, curator ids from
 * GET /v0/curators, verified curators only): curator() and owner() read on-chain for each of its
 * 204 vaults, each address paired with the curator the API matched for that vault. 64 addresses,
 * 34 curators, no address claimed by two curators. An address not listed here is shown as the
 * address, never guessed.
 */
const MORPHO_CURATOR_ADDRESSES: Readonly<Record<string, readonly string[]>> = {
  '9summits': ['1:0x2ca1fac7e626bc2e2122578e07772098f4f4f7cb'],
  api3: ['1:0x24db7c6f689e480d6e5d45dad400cc4456c832f0'],
  armitage: ['1:0x4687e45bb5518a995913a24bb2816fe2031d74d8'],
  'august-digital': [
    '1:0xa81ae7d57d68fd6ef76a3082134bd2f3019aec24',
    '143:0xa81ae7d57d68fd6ef76a3082134bd2f3019aec24',
  ],
  bitwise: ['1:0xb5933f4e9f29e9e92dba92b643b37a270204de82'],
  clearstar: [
    '1:0x5634520dd1c044fd8e589a7113c2d8f8f279fc24',
    '1:0x72882eb5d27c7088dfa6dde941dd42e5d184f0ef',
    '143:0x5634520dd1c044fd8e589a7113c2d8f8f279fc24',
    '42161:0x5634520dd1c044fd8e589a7113c2d8f8f279fc24',
  ],
  'damm-capital': ['42161:0x864d311823e2bd71a910b3e82fdea72ce935bd81'],
  dialectic: ['1:0x36ba7c92cd68051fb304bd4580c4a51c1d376532'],
  'eco-vaults-shf': ['1:0xc5fa35a7da6798211d4acd6b1d36f2f3e8c6dbdb'],
  feather: ['1:0x66d702c8f95a2e5a2a018e1cb0edc4aea4e58a27'],
  flowdesk: [
    '1:0x20e81490ef909143d9d6715150cb234e5597e350',
    '1:0xa817e31c4b9b3a5a596bb2e81d5068030b1778ec',
  ],
  flowmark: ['1:0xe5f7d857c129a6349f2a150665dcff4fef979744'],
  galaxy: ['1:0xa13094eced689b7419baba12851374424c1486f1'],
  gauntlet: [
    '1:0x256dac8fad2788f4182a42ce8f26029f0ded7cf9',
    '1:0x9e33faae38ff641094fa68c65c2ce600b3410585',
    '1:0xc684c6587712e5e7bdf9fd64415f23bd2b05faec',
    '42161:0x9e33faae38ff641094fa68c65c2ce600b3410585',
  ],
  hakutora: ['1:0x2413a57fbd695f6b13c1d8d7d30ee10fa61b1b02'],
  hyperithm: [
    '1:0x75178137d3b4b9a0f771e0e149b00fb8167ba325',
    '143:0x75178137d3b4b9a0f771e0e149b00fb8167ba325',
    '42161:0x75178137d3b4b9a0f771e0e149b00fb8167ba325',
  ],
  keyrock: [
    '1:0x9ea3709e1a3f0b9501dd4a66163861d9bcce7a08',
    '1:0xba75546acd56b3a9142f94f179b03970ee4283fd',
  ],
  kpk: [
    '1:0x7a2ce012fe37db488c24e31f5e38816cad82b45e',
    '1:0x7e43df1c1c5a2245858b60d4655fda83704e4171',
    '1:0x834e1c1ea40173b82106f9177646b66d96ae7de8',
    '1:0xa2ae32ab472bbc1cef8d5a6f0712c652e414ff62',
    '1:0xe5aec7d0e795456f90cebefba56470f0e5dfc075',
    '1:0xeacfa855d172f1b40d9b04245960b2c12266c5f5',
    '1:0xf8182e5827c06a47a985ec565a3bcd56437a97be',
    '1:0xff9394fad2d05b53f49d24d9d1c7feb9f5138917',
    '1:0xffbcf26270a90fcdaaf56acf6e235730b04546c4',
    '42161:0xb3e0fe1ac9acabc64132171cd88a91312da71c25',
  ],
  'mev-capital': ['1:0x38afc3aa2c76b4ca1f8e1daba68e998e1f4782db'],
  presto: [
    '1:0x1378006f3e864e58ded34e9e2625e7b86b942e22',
    '1:0x1457acc027d96c57b63def06261cae76aa8f4472',
  ],
  're-xyz': [
    '1:0x623148242704e653c9d602cf99b7855dd1ac3ae5',
    '143:0x623148242704e653c9d602cf99b7855dd1ac3ae5',
  ],
  're7-labs': [
    '1:0xa58f41ddfd3e8e601349dbf5ac0213f614150f0f',
    '1:0xe86399fe6d7007fdecb08a2ee1434ee677a04433',
  ],
  rockawayx: [
    '1:0xbbacdcfb9691dfa1066ab29edfcc4a73f6def918',
    '143:0xbbacdcfb9691dfa1066ab29edfcc4a73f6def918',
  ],
  sentora: ['1:0x9e396de3312d373b87f9bd8763fb48184b42aac0'],
  sharpbyte: [
    '1:0x73fced2cb2432ff354ab29e9ddc1fbdb203d8fda',
    '143:0x73fced2cb2432ff354ab29e9ddc1fbdb203d8fda',
  ],
  singularv: ['1:0x46057881e0b9d190920fb823f840b837f65745d5'],
  'sky-money': ['1:0x3f32bc09d41ee699844f8296e806417d6bf61bba'],
  sparkdao: [
    '1:0x0f963a8a8c01042b69054e787e5763abbb0646a3',
    '1:0xff070333654aae76a0a77465e4f0fd101c57c03f',
  ],
  'stake-dao': ['1:0xc80556c2054a3eff93096c35fa769ac8a557f9ce'],
  'steakhouse-financial': [
    '1:0x622e19d6903bd4507cfc70b31d5b99535114c0fc',
    '1:0x827e86072b06674a077f592a531dce4590adecdb',
    '143:0x827e86072b06674a077f592a531dce4590adecdb',
    '42161:0x827e86072b06674a077f592a531dce4590adecdb',
  ],
  touchstone: ['1:0x0324cd101ecd78f0667a25668ef05842c9136eff'],
  ultrayield: ['1:0x1280e86cd7787ffa55d37759c0342f8cd3c7594a'],
  'unified-labs': [
    '1:0xe776512de9912e8a7abd4bfd1e48746c59f59ff4',
    '143:0xe776512de9912e8a7abd4bfd1e48746c59f59ff4',
  ],
  yearn: ['1:0x90d0f26025571295d18a6c041e47450b81886b51'],
};

const MORPHO_CURATOR_BY_ADDRESS = new Map(
  Object.entries(MORPHO_CURATOR_ADDRESSES).flatMap(([id, keys]) => keys.map((k) => [k, id])),
);

/** The registry curator of a Morpho vault curator (or owner) address on a chain, if known. */
export function morphoCuratorByAddress(chainId: number, address: string): Curator | null {
  const id = MORPHO_CURATOR_BY_ADDRESS.get(`${chainId}:${address.toLowerCase()}`);
  return id ? (curatorById(id) ?? null) : null;
}
