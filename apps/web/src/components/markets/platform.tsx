import { providerLogo } from '@/lib/logos';
import { Avatar } from '../ui';

export type Platform = 'morpho' | 'tydro' | 'euler' | 'aave' | 'spark' | 'compound' | 'curvance';

/** Label shown for the platform a market is on, and the short name used in link text. */
export const PLATFORM_LABEL: Record<Platform, string> = {
  morpho: 'Morpho',
  tydro: 'Tydro (Aave v3)',
  euler: 'Euler v2',
  aave: 'Aave v3',
  spark: 'SparkLend',
  compound: 'Compound v3',
  curvance: 'Curvance',
};
export const PLATFORM_SHORT: Record<Platform, string> = {
  morpho: 'Morpho',
  tydro: 'Tydro',
  euler: 'Euler',
  aave: 'Aave',
  spark: 'SparkLend',
  compound: 'Compound',
  curvance: 'Curvance',
};
const INITIALS: Record<Platform, string> = {
  morpho: 'Mo',
  tydro: 'Ty',
  euler: 'Eu',
  aave: 'Aa',
  spark: 'Sp',
  compound: 'Co',
  curvance: 'Cu',
};

const MORPHO_APP = 'https://app.morpho.org';

/** Chain slugs on app.morpho.org (the same ones the vault pages use). */
const MORPHO_CHAIN_SLUG: Record<number, string> = {
  1: 'ethereum',
  42161: 'arbitrum',
  143: 'monad',
};

/** The market on the Morpho app; the app home for a chain we have no slug for. */
export function morphoMarketUrl(chainId: number, marketId: string): string {
  const chain = MORPHO_CHAIN_SLUG[chainId];
  return chain ? `https://app.morpho.org/${chain}/market/${marketId}` : MORPHO_APP;
}

/** Tydro has no reserve deep link we have verified, so this is the app. */

/** Provider mark (our own logo, never invented) with initials as the fallback. */
export function PlatformMark({ platform, size = 16 }: { platform: Platform; size?: 16 | 20 }) {
  return <Avatar text={INITIALS[platform]} src={providerLogo(platform)} tone="soft" size={size} />;
}

/** Mark and label on one line. */
export function PlatformLabel({
  platform,
  className = '',
}: {
  platform: Platform;
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      <PlatformMark platform={platform} />
      <span>{PLATFORM_LABEL[platform]}</span>
    </span>
  );
}
