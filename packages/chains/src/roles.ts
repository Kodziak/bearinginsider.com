import type { Abi } from 'viem';
import {
  erc20Abi,
  midasDepositVaultAbi,
  midasFeedAbi,
  midasRedemptionVaultAbi,
  vault4626Abi,
  avantPriceStorageAbi,
  atomaVaultAbi,
} from './abis';

/** What a tracked contract is. Decides which ABI decodes its logs. */
export const CONTRACT_ROLES = [
  'midas.token',
  'midas.feed',
  'midas.deposit_vault',
  'midas.redemption_vault',
  'accountable.shares',
  'accountable.loan',
  'avant.shares',
  'avant.price_storage',
  'atoma.shares',
] as const;
export type ContractRole = (typeof CONTRACT_ROLES)[number];

export const ROLE_ABI: Record<ContractRole, Abi> = {
  'midas.token': erc20Abi,
  'midas.feed': midasFeedAbi,
  'midas.deposit_vault': midasDepositVaultAbi,
  'midas.redemption_vault': midasRedemptionVaultAbi,
  'accountable.shares': [...erc20Abi, ...vault4626Abi],
  'accountable.loan': [],
  'avant.shares': [...erc20Abi, ...vault4626Abi],
  'avant.price_storage': avantPriceStorageAbi,
  'atoma.shares': [...erc20Abi, ...vault4626Abi, ...atomaVaultAbi],
};
