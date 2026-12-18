import type { VaultSummary } from '@/lib/data';
import { RISK_KEYS, type RiskBySlug, type RiskFacts, type RiskKey } from '@/lib/risk-facts';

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
    ember,
    pareto,
    wildcat,
    concrete,
    royco,
    onchain: _onchain,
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
  if (pareto) out.pareto = { asset: pareto.asset } as VaultSummary['pareto'];
  if (concrete) out.concrete = { asset: concrete.asset } as VaultSummary['concrete'];
  if (royco) out.royco = { kind: royco.kind } as VaultSummary['royco'];
  if (ember) out.ember = { deposit: ember.deposit } as VaultSummary['ember'];
  if (wildcat) out.wildcat = { asset: wildcat.asset } as VaultSummary['wildcat'];
  // apy-windows singleRate, vault-table tranche
  if (upshift)
    out.upshift = { netApyWindowDays: upshift.netApyWindowDays } as VaultSummary['upshift'];
  if (earn)
    out.earn = { tranche: earn.tranche, apyWindowDays: earn.apyWindowDays } as VaultSummary['earn'];
  // The observations behind the windows are for the detail page and the API.
  if (apyWindows) out.apyWindows = { d1: apyWindows.d1, d7: apyWindows.d7, d30: apyWindows.d30 };
  return out;
}

/**
 * Risk facts for the client table, packed: every string (text, detail, source, as-of) once in a
 * table, each fact as [known, text, detail, source, asOf, sort number]. Most details repeat across
 * a provider's products, so this is a fraction of the plain objects (the risk view was 700 KB more).
 */
export interface PackedRisk {
  s: string[];
  r: Record<string, Record<RiskKey, PackedFact>>;
}
type PackedFact = [0 | 1, number, number, number, number, number | null];

const SORT_NUMBER: Record<RiskKey, (r: RiskFacts) => number | null> = {
  audits: (r) => r.audits.count,
  control: (r) => r.control.timelockSeconds,
  price: () => null,
  holders: (r) => r.holders.top10Share,
  exit: () => null,
  incidents: (r) => r.incidents.count,
};

export function packRisk(risk: RiskBySlug): PackedRisk {
  const s: string[] = [];
  const at = new Map<string, number>();
  const idx = (x: string | null) => {
    const k = x ?? '';
    let i = at.get(k);
    if (i === undefined) {
      i = s.push(k) - 1;
      at.set(k, i);
    }
    return i;
  };
  const r: PackedRisk['r'] = {};
  for (const [slug, f] of Object.entries(risk))
    r[slug] = Object.fromEntries(
      RISK_KEYS.map((k) => [
        k,
        [
          f[k].known ? 1 : 0,
          idx(f[k].text),
          idx(f[k].detail),
          idx(f[k].source),
          idx(f[k].asOf),
          SORT_NUMBER[k](f),
        ] satisfies PackedFact,
      ]),
    ) as Record<RiskKey, PackedFact>;
  return { s, r };
}

/** The packed facts back as RiskFacts. Only what the table reads is filled (no kinds, no term). */
export function unpackRisk(p: PackedRisk): RiskBySlug {
  const out: RiskBySlug = {};
  for (const [slug, f] of Object.entries(p.r)) {
    const fact = (k: RiskKey) => {
      const [known, t, d, src, a] = f[k];
      return {
        known: known === 1,
        text: p.s[t]!,
        detail: p.s[d]!,
        source: p.s[src]!,
        asOf: p.s[a] || null,
      };
    };
    const n = (k: RiskKey) => f[k][5];
    out[slug] = {
      audits: { ...fact('audits'), count: n('audits'), newest: null },
      control: { ...fact('control'), kinds: [], timelockSeconds: n('control') },
      price: { ...fact('price'), kind: null },
      holders: { ...fact('holders'), top10Share: n('holders'), count: null },
      exit: { ...fact('exit'), term: null },
      incidents: { ...fact('incidents'), count: n('incidents') ?? 0 },
    };
  }
  return out;
}
