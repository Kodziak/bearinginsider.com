import type { VaultSummary } from './data';
import { PROVIDER_NAME } from './format';

export interface FlowRow {
  v: VaultSummary;
  flows: number;
}

/** Largest inflows and outflows, `n` of each, biggest inflow first and biggest outflow last. */
export function netFlowRows(vaults: VaultSummary[], n = 5): FlowRow[] {
  const rows = vaults
    .filter((v) => v.netFlows30dUsd !== null && v.netFlows30dUsd !== 0)
    .map((v) => ({ v, flows: v.netFlows30dUsd! }));
  const ins = rows.filter((r) => r.flows > 0).toSorted((a, b) => b.flows - a.flows);
  const outs = rows.filter((r) => r.flows < 0).toSorted((a, b) => a.flows - b.flows);
  return [...ins.slice(0, n), ...outs.slice(0, n).toReversed()];
}

/** "Midas", "Midas and Atoma", "Midas, Atoma and Avant". */
const names = (xs: string[]) =>
  xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;

const provider = (p: string) => PROVIDER_NAME[p] ?? p;

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Subtitle of the net flows card, from the rows it draws and the products that have flow data at
 * all, so the counts and provider names always match what is on screen.
 */
export function netFlowsSubtitle(
  rows: FlowRow[],
  vaults: Pick<VaultSummary, 'provider' | 'netFlows30dUsd'>[],
): string {
  const withData = vaults.filter((v) => v.netFlows30dUsd !== null);
  const covered = [...new Set(withData.map((v) => provider(v.provider)))].toSorted();
  const shown = [...new Set(rows.map((r) => provider(r.v.provider)))].toSorted();
  const ins = rows.filter((r) => r.flows > 0).length;
  const outs = rows.filter((r) => r.flows < 0).length;
  const parts = [
    ins ? count(ins, 'largest inflow', 'largest inflows') : null,
    outs ? count(outs, 'largest outflow', 'largest outflows') : null,
  ].filter(Boolean);
  const head = 'Tokens minted minus tokens redeemed, at the latest price.';
  if (!rows.length) return head;
  const scope =
    covered.length === 1
      ? `Only ${covered[0]} products have flow data (${withData.length}).`
      : `${withData.length} products have flow data, from ${names(covered)}${
          shown.length < covered.length ? `; the rows shown are ${names(shown)}` : ''
        }.`;
  return `${head} The ${parts.join(' and ')}. ${scope}`;
}
