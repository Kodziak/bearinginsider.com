import type { VaultSummary } from '@/lib/data';

/**
 * A summary cut down to what the vault table reads on the client. The full summary carries each
 * provider's snapshot entry (Morpho allocations, Nest price history, Lagoon performance), which
 * the table never shows but the page would serialise into every filter click: /vaults was 2.4 MB
 * of payload. Keep this in step with the fields VaultTable and its helpers read from the facts.
 */
export function tableRow(v: VaultSummary): VaultSummary {
  const {
    morpho,
    lagoon: _lagoon,
    euler: _euler,
    kamino: _kamino,
    upshift,
    nest: _nest,
    accountable,
    atoma: _atoma,
    earn,
    apyWindows,
    ...rest
  } = v;
  // The sparkline needs its shape, not 17 digits per point.
  const out: VaultSummary = { ...rest, spark: rest.spark.map((x) => Number(x.toPrecision(6))) };
  // yield-sources earnsIn
  if (morpho) out.morpho = { asset: { symbol: morpho.asset.symbol } } as VaultSummary['morpho'];
  if (accountable)
    out.accountable = { assetSymbol: accountable.assetSymbol } as VaultSummary['accountable'];
  // apy-windows singleRate, vault-table tranche
  if (upshift)
    out.upshift = { netApyWindowDays: upshift.netApyWindowDays } as VaultSummary['upshift'];
  if (earn)
    out.earn = { tranche: earn.tranche, apyWindowDays: earn.apyWindowDays } as VaultSummary['earn'];
  // The observations behind the windows are for the detail page and the API.
  if (apyWindows) out.apyWindows = { d1: apyWindows.d1, d7: apyWindows.d7, d30: apyWindows.d30 };
  return out;
}
