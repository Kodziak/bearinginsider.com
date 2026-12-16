import { RowBones, SizedCard, FilterBone, TextBlock } from './parts';

/**
 * The unified markets page: the filter card, the first two table cards and the sources note under it.
 * Heights are measured on the loaded page; the table card is clipped, the rows are generous.
 */
export function MorphoMarketsSkeleton() {
  return (
    <>
      <SizedCard label="Loading markets filters" h={[198, 171, 115, 115]}>
        <FilterBone h={[198, 171, 115, 115]} pills={3} />
      </SizedCard>
      <SizedCard label="Loading lending markets" h={[1567, 1496, 1096, 690]}>
        <RowBones n={9} h={[170, 111, 72, 72]} cols={3} />
      </SizedCard>
      <SizedCard label="Loading more lending markets" h={[4037, 3092, 2055, 2055]}>
        <RowBones n={28} h={[170, 111, 72, 72]} cols={3} />
      </SizedCard>
      <TextBlock h={[1034, 613, 613, 613]} lines={14} />
    </>
  );
}
