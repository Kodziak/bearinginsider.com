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
