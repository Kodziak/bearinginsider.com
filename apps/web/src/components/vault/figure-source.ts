import type { VaultSummary } from '@/lib/data';

/** Where a vault's headline figures come from and when they were read, in plain words. */
export interface FigureSource {
  label: string;
  /** ISO time or epoch ms of the read. Null when the provider data carries none. */
  asOf: string | number | null;
}

export function headlineSource(
  v: VaultSummary,
  ctx: { morphoFetchedAt: string | null; lastPriceDay: number | null; now: number },
): FigureSource {
  if (v.morpho)
    return v.morpho.onchainAt
      ? {
          label:
            'on-chain share-price reads (curator, fees and USD prices are from the last Morpho API snapshot)',
          asOf: v.morpho.onchainAt,
        }
      : { label: 'Morpho API, vault state', asOf: ctx.morphoFetchedAt };
  if (v.kamino) return { label: 'Kamino API, vault state', asOf: v.kamino.fetchedAt };
  if (v.euler) return { label: 'Euler Data API, vault rates', asOf: v.euler.fetchedAt };
  if (v.lagoon) return { label: 'Lagoon API, vault performance', asOf: v.lagoon.fetchedAt };
  if (v.upshift) return { label: 'Upshift API, vault state', asOf: v.upshift.fetchedAt };
  if (v.nest) return { label: 'Nest API, vault state', asOf: v.nest.fetchedAt };
  if (v.accountable)
    return { label: 'Accountable API, vault state', asOf: v.accountable.fetchedAt };
  if (v.atoma)
    return {
      label: 'Atoma vault contract, on-chain read',
      asOf: v.atoma.blockAt ?? v.atoma.fetchedAt,
    };
  if (v.earn)
    return {
      label: 'Avant vault contract, on-chain read',
      asOf: v.earn.blockAt ?? v.earn.fetchedAt,
    };
  return {
    label: v.provider === 'midas' ? 'Midas NAV feed, on-chain' : 'On-chain data',
    asOf: ctx.lastPriceDay ?? ctx.now,
  };
}

/** Raw feed, event and field names in a source string, turned into plain words. */
export function plain(text: string): string {
  return text
    .replace(' (AnswerUpdated, on-chain)', ', on-chain')
    .replace(/ \((?:apyFarmRewards|apyIncentives)\)/g, '')
    .replace(
      'midas-apps/contracts · addresses.ts',
      'Midas contract address list, open-source repository',
    )
    .replace('daily_supply', 'daily share-token supply');
}

/** Source line under one of the three question columns. */
export function columnSource(
  v: VaultSummary,
  column: 'exposure' | 'exit',
  src: FigureSource,
): FigureSource {
  const indexed = ['midas', 'accountable', 'avant', 'atoma'].includes(v.provider);
  if (column === 'exposure' && indexed && !v.earn && !v.atoma)
    return { label: 'own indexer (share-token transfers) and contract reads', asOf: src.asOf };
  if (column === 'exit' && v.provider === 'midas')
    return { label: 'Midas redemption vault configuration, on-chain', asOf: src.asOf };
  return src;
}
