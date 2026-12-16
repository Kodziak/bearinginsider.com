import { initials } from '@/lib/format';
import { tokenLogo } from '@/lib/token-logo';
import { Avatar } from './ui';

/** A token's logo, found by chain and contract address; initials when we have none. */
export function TokenMark({
  chain,
  address,
  symbol,
  size = 28,
}: {
  chain: number | 'solana';
  address: string | null | undefined;
  symbol: string;
  size?: 16 | 20 | 28 | 36 | 48;
}) {
  return <Avatar text={initials(symbol)} src={tokenLogo(chain, address)} tone="soft" size={size} />;
}
