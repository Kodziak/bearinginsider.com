import 'server-only';
import { moveNote } from '@/components/overview/recent-changes';
import type { RowNotes, VaultTableData } from '@/components/vault-table';
import { getTbill } from './benchmarks';
import { getChanges, type Changes } from './changes';
import { getUniverse, type VaultSummary } from './data';
import { applyFilters, filtersHref, type TermsBySlug, type VaultFilters } from './filters';
import { signed } from './format';
import { DRIVER_LABEL, yieldDrivers } from './overview';
import type { RiskBySlug } from './risk-facts';
import { getRiskFacts } from './risk-facts.server';
import { packRisk, tableRow } from './table-rows';
import { getTerms } from './terms';
import { groupVaults } from './vault-groups';

/** Table rows that come with /vaults; "Show more" and the sorts bring the others. */
export const FIRST_ROWS = 30;

/** An APY move this large over 7 days gets a pill in the row (ratio points). */
const ROW_MOVE_MIN = 0.02;

interface Inputs {
  terms?: TermsBySlug;
  risk?: RiskBySlug;
  changes: Changes | null;
  view: 'overview' | 'yield' | 'risk';
  tbillApy: number | null;
}

const pickSlugs = <T>(from: Record<string, T>, vaults: VaultSummary[]): Record<string, T> =>
  Object.fromEntries(vaults.flatMap((v) => (from[v.slug] ? [[v.slug, from[v.slug]!]] : [])));

/** Only what the client table reads, for the rows it gets: see tableRow. */
export function vaultTableData(
  vaults: VaultSummary[],
  { terms, risk, changes, view }: Inputs,
): VaultTableData {
  // Why-tags and notable APY moves per product. The category word is left out: the row shows it.
  const moves = new Map((changes?.apy ?? []).map((m) => [m.slug, m]));
  const notes: RowNotes = {};
  for (const v of vaults) {
    const mv = moves.get(v.slug);
    const big = mv && Math.abs(mv.change) >= ROW_MOVE_MIN && !mv.outlier ? mv : null;
    const tags = yieldDrivers(v).filter((t) => t !== DRIVER_LABEL[v.category]);
    if (!big && !tags.length) continue;
    notes[v.slug] = {
      tags,
      move: big
        ? { text: `APY ${signed(big.change * 100, 1, ' pp')} in 7d`, note: moveNote(big) }
        : null,
    };
  }
  return {
    vaults: vaults.map(tableRow),
    terms: terms ? pickSlugs(terms, vaults) : undefined,
    risk: risk && view === 'risk' ? packRisk(pickSlugs(risk, vaults)) : undefined,
    notes,
  };
}

/** The first rows as the table groups them, and how many there are in all. */
export function firstVaultRows(
  data: VaultTableData,
  tbillApy: number | null,
): { data: VaultTableData; counts: { rows: number; noData: number } } | null {
  const entries = groupVaults(
    data.vaults.filter((v) => v.excluded !== 'no-data'),
    tbillApy,
  );
  if (entries.length <= FIRST_ROWS) return null;
  const keep = new Set(entries.slice(0, FIRST_ROWS).flatMap((e) => e.members.map((m) => m.slug)));
  const vaults = data.vaults.filter((v) => keep.has(v.slug));
  return {
    data: {
      vaults,
      terms: data.terms ? pickSlugs(data.terms, vaults) : undefined,
      risk: data.risk ? { s: data.risk.s, r: pickSlugs(data.risk.r, vaults) } : undefined,
      notes: data.notes ? pickSlugs(data.notes, vaults) : undefined,
    },
    counts: {
      rows: entries.length,
      noData: data.vaults.filter((v) => v.excluded === 'no-data').length,
    },
  };
}

export const vaultListUrl = (params: VaultFilters) => filtersHref('/list-data/vaults', params);

/** Every row /vaults shows for these filters. */
export async function loadVaultList(params: VaultFilters): Promise<VaultTableData> {
  const [u, tbill] = await Promise.all([getUniverse(), getTbill().catch(() => null)]);
  const termsLoad = getTerms(u);
  const [terms, changes, risk] = await Promise.all([
    termsLoad,
    getChanges(u).catch(() => null),
    getRiskFacts(u, termsLoad, { holders: params.view === 'risk' || !!params.top10 }).catch(
      () => undefined,
    ),
  ]);
  const tbillApy = tbill?.apy ?? null;
  const view = params.view === 'yield' || params.view === 'risk' ? params.view : 'overview';
  return vaultTableData(applyFilters(u.vaults, params, terms, tbillApy, risk), {
    terms,
    risk,
    changes,
    view,
    tbillApy,
  });
}
