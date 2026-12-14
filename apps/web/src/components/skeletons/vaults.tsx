import { TableCardSkeleton } from './parts';

/** The vault table card: filter bar on top, 289 rows below (the skeleton shows the first screens). */
export function VaultsSkeleton() {
  return (
    <TableCardSkeleton
      label="Loading vaults"
      h={[1800, 1500, 1400, 1300]}
      filter={[316, 160, 112, 112]}
      rowH={[138, 105, 97, 95]}
    />
  );
}
