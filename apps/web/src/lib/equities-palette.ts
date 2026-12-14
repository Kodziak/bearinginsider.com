import { CHAIN_COLOR } from './palette';

/**
 * Chain colours for the tokenized-equity supply charts. Reuses the shared chain colours where a chain has
 * one and adds the chains only the equity issuers use. None is green; each clears 3:1 on the white surface.
 */
const EXTRA: Record<number, string> = {
  56: '#8f7a2a',
  10: '#c4493e',
  5000: '#4a4f58',
  196: '#8a8f98',
  4663: '#9a6b3f',
};

export const equityChainColor = (chainId: number): string =>
  EXTRA[chainId] ?? (CHAIN_COLOR as Record<number, string>)[chainId] ?? CHAIN_COLOR.multi;
