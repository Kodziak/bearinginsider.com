import { accountableProducts } from './accountable.generated';
import { atomaProducts } from './atoma';
import { avantProducts } from './avant';
import { PRODUCT_CATEGORY } from './categories';
import { midasProducts } from './midas.generated';
import type { Product, TrackedContract } from './types';

export * from './types';
export * from './categories';
export * from './curators';
export * from './audits';
export * from './product-profiles';
export * from './nest';
export * from './ember';

/** Every product, with the issuer-sourced category from categories.ts where there is one. */
export const PRODUCTS: Product[] = [
  ...midasProducts,
  ...accountableProducts,
  ...avantProducts,
  ...atomaProducts,
].map((p) => {
  const c = PRODUCT_CATEGORY[p.slug];
  return c ? { ...p, category: c.category } : p;
});

export interface RegistryContract extends TrackedContract {
  productSlug: string;
  chainId: number;
}

/** Every tracked contract, flattened. Addresses are lowercased (the DB key). */
export function registryContracts(products: Product[] = PRODUCTS): RegistryContract[] {
  return products.flatMap((product) =>
    product.deployments.flatMap((deployment) =>
      deployment.contracts.map((contract) => ({
        ...contract,
        address: contract.address.toLowerCase() as `0x${string}`,
        productSlug: product.slug,
        chainId: deployment.chainId,
      })),
    ),
  );
}
export * from './lagoon';
