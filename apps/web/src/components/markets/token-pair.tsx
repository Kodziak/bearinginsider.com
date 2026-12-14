import { initials } from '@/lib/format';
import { productLogo, tokenLogo } from '@/lib/logos';
import type { MorphoToken } from '@/lib/morpho';
import { Avatar } from '../ui';

/** Short readable symbol for the badge: as is up to 5 characters, else its capitals. */
function badgeSymbol(symbol: string): string {
  const s = symbol.replace(/[^A-Za-z0-9]/g, '');
  if (s.length <= 5) return s.toUpperCase();
  const caps = s.replace(/[^A-Z0-9]/g, '');
  return (caps.length >= 2 ? caps : s).slice(0, 4);
}

/**
 * A main mark with the second token on its bottom-right corner: the token's own logo when we
 * have one, else its symbol as a small pill.
 */
export function PairBadge({
  main,
  second,
  title,
  size = 28,
  tone = 'soft',
}: {
  main: { symbol: string; logo: string | null };
  second: { symbol: string; logo: string | null };
  title: string;
  size?: 28 | 36;
  tone?: 'accent' | 'soft';
}) {
  const big = size === 36;
  return (
    <span
      className={`relative inline-flex shrink-0 ${
        second.logo ? (big ? 'mr-2 mb-1.5' : 'mr-1.5 mb-1') : big ? 'mr-6 mb-2' : 'mr-5 mb-1.5'
      }`}
      title={title}
    >
      <Avatar text={initials(main.symbol)} src={main.logo} tone={tone} size={size} />
      {second.logo ? (
        <span
          aria-hidden
          className={`absolute rounded-full bg-surface ring-2 ring-surface ${
            big ? '-right-2 -bottom-1.5' : '-right-1.5 -bottom-1'
          }`}
        >
          <Avatar text="" src={second.logo} size={big ? 20 : 16} />
        </span>
      ) : (
        <span
          aria-hidden
          className={`absolute inline-flex items-center rounded-full bg-tile font-mono leading-none font-medium text-muted ring-2 ring-surface ${
            big
              ? '-right-3.5 -bottom-2 h-[17px] px-1.5 text-[9px]'
              : '-right-3.5 -bottom-2 h-[15px] px-1 text-[8px]'
          }`}
        >
          {badgeSymbol(second.symbol)}
        </span>
      )}
    </span>
  );
}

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
