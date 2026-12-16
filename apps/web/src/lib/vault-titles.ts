import type { VaultSummary } from './data';

/**
 * Title candidates, best first. Searches pair the product with its platform ("avkbtc avant"),
 * so a name that does not say the platform gets "on <platform>".
 */
export function vaultTitles(
  name: string,
  symbol: string | undefined,
  providerName: string,
): string[] {
  const named = name.toLowerCase().includes(providerName.toLowerCase())
    ? name
    : `${name} on ${providerName}`;
  return [
    symbol && symbol !== name ? `${named} (${symbol}): yield, TVL and risk facts` : null,
    `${named}: yield, TVL and risk facts`,
    `${named}: yield and TVL`,
    `${name} yield and TVL`,
  ].filter((t): t is string => !!t);
}

const sameChains = (a: VaultSummary, b: VaultSummary) => a.chains.join() === b.chains.join();

/**
 * Titles for a vault whose name another tracked vault also has. They name what tells the two
 * apart: the chain, the platform, the Morpho vault version, the share symbol, else the address.
 */
export function twinTitles(
  v: VaultSummary,
  twins: VaultSummary[],
  providerName: string,
  chains: string,
): string[] {
  const near = twins.filter((x) => sameChains(x, v) && x.provider === v.provider);
  let where: string;
  if (!twins.some((x) => sameChains(x, v))) where = chains;
  else if (!near.length) where = `${providerName}, ${chains}`;
  else {
    const version = v.morpho?.version;
    const symbol = v.morpho?.symbol;
    const address = v.slug.match(/0x[0-9a-f]{40}$/i)?.[0];
    where =
      version && near.every((x) => x.morpho?.version !== version)
        ? `${providerName} ${version.toUpperCase()}, ${chains}`
        : symbol && near.every((x) => x.morpho?.symbol !== symbol)
          ? `${symbol}, ${chains}`
          : address
            ? `${address.slice(0, 6)}…${address.slice(-4)}, ${chains}`
            : `${providerName}, ${chains}`;
  }
  return [`${v.name} (${where}): yield and TVL`, `${v.name} (${where})`];
}
