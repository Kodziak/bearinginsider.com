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
