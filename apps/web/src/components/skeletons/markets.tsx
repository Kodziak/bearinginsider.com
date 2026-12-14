import { RowBones, SizedCard, FilterBone, TextBlock } from './parts';

/**
 * The unified markets page: the filter card, the one table card and the sources note under it.
 * Heights are measured on the loaded page; the table card is clipped, the rows are generous.
 */
export function MorphoMarketsSkeleton() {
  return (
    <>
      <SizedCard label="Loading markets filters" h={[198, 171, 115, 115]}>
        <FilterBone h={[198, 171, 115, 115]} pills={3} />
      </SizedCard>
      <SizedCard label="Loading lending markets" h={[9556, 5671, 4243, 3914]}>
        <RowBones n={60} h={[170, 111, 72, 72]} cols={3} />
      </SizedCard>
      <TextBlock h={[1034, 613, 613, 613]} lines={14} />
    </>
  );
}
