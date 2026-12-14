import { PairBadge } from '../markets/token-pair';

/** Collateral mark at full size, the borrowed asset on its bottom-right corner. */
export function PairMark({
  collateralSymbol,
  logo,
  loanSymbol,
  loanLogo,
}: {
  collateralSymbol: string;
  logo: string | null;
  loanSymbol: string;
  loanLogo: string | null;
}) {
  return (
    <PairBadge
      main={{ symbol: collateralSymbol, logo }}
      second={{ symbol: loanSymbol, logo: loanLogo }}
      title={`Collateral ${collateralSymbol}, borrow ${loanSymbol}`}
      tone="accent"
    />
  );
}
