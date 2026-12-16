import { initials } from '@/lib/format';
import { productLogo } from '@/lib/logos';
import { tokenLogo } from '@/lib/token-logo';
import type { MorphoToken } from '@/lib/morpho';
import { Avatar } from '../ui';
import { PairBadge } from './pair-badge';

export { PairBadge };

/** Collateral mark at full size, loan token on its bottom-right corner. */
export function TokenPair({
  collateral,
  loan,
  chainId,
  size = 28,
}: {
  collateral: MorphoToken;
  loan: MorphoToken;
  chainId: number;
  size?: 28 | 36;
}) {
  return (
    <PairBadge
      main={{
        symbol: collateral.symbol,
        logo:
          (collateral.product ? productLogo(collateral.product) : null) ??
          tokenLogo(chainId, collateral.address),
      }}
      second={{ symbol: loan.symbol, logo: tokenLogo(chainId, loan.address) }}
      title={`Collateral ${collateral.symbol}, loan ${loan.symbol}`}
      size={size}
    />
  );
}

/** Compact pair for dense lists: collateral mark with the loan mark overlapping its edge. */
export function MiniPair({
  chainId,
  tokens,
  collateralSymbol,
  loanSymbol,
}: {
  chainId: number;
  tokens: { loan: string; collateral: string | null } | undefined;
  collateralSymbol: string;
  loanSymbol: string | null;
}) {
  const coll = tokenLogo(chainId, tokens?.collateral);
  const loan = tokenLogo(chainId, tokens?.loan);
  return (
    <span aria-hidden className="inline-flex shrink-0 items-center">
      <Avatar text={initials(collateralSymbol)} src={coll} tone="soft" size={20} />
      {loanSymbol ? (
        <span className="-ml-1.5 rounded-full ring-2 ring-surface">
          <Avatar text={initials(loanSymbol)} src={loan} tone="soft" size={16} />
        </span>
      ) : null}
    </span>
  );
}
