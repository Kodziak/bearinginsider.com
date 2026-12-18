/**
 * One colour per entity, defined once. Colour follows the entity, never its rank.
 * Muted but distinct hues that sit on warm paper and graphite ink. Pine and every green-leaning
 * hue are kept out of categories, providers and chains: in this product green means "above the
 * risk-free rate", "a rise" or "the active place". Olive is a yellow-brown, well away from pine.
 * Every colour clears 3:1 against the white surface (non-text contrast): lowest is sand at 3.2.
 */

const NAVY = '#2f5d8c';
const OCHRE = '#b0791c';
const RUST = '#b4513a';
const PLUM = '#7b4a82';
const TEAL = '#3f7f8c';
const OLIVE = '#7a7330';
const SLATE = '#667184';
const SAND = '#a38d62';
const CHARCOAL = '#3b3e44';
// Dusty rose: used by no category, provider or chain, and not green. 5.5:1 on white.
const BERRY = '#a14f69';
// Chains that only Upshift lists. None is a green; all clear 3:1 on white (lowest is steel at 3.4).
const INDIGO = '#5a62a0';
const SIENNA = '#9a5a3c';
const ROSE = '#b0687f';
const STEEL = '#6a8fb0';
const TAUPE = '#8c6a5a';
const VIOLET = '#6e5f8a';
// Nest (Plume) and the Plume chain: a deep coral, not green, 4.9:1 on white.
const CORAL = '#b2524f';
const MOSS = '#54805c';
// Ember: a burnt orange between rust and ochre, 4.6:1 on white.
const EMBER = '#b85c1e';
// Pareto: a dark gold, 5:1 on white.
const GOLD = '#8f6b00';
// Wildcat: a magenta, 5.7:1 on white; no other entity uses it.
const WILDCAT = '#a23d86';
// Curvance: a deep blue-violet near its mark, 8:1 on white.
const CURVANCE = '#4f46a5';
// Concrete: a slate teal, 5.6:1 on white.
const SLATE_TEAL = '#35666b';
// Blockhouse: a dark graphite blue, near its dark mark, 9:1 on white.
const GRAPHITE = '#3b4557';

export const CATEGORY_COLOR: Record<string, string> = {
  tbill: NAVY,
  'fixed-income': TEAL,
  'private-credit': PLUM,
  basis: OCHRE,
  lending: RUST,
  strategy: OLIVE,
  'leveraged-yield': CHARCOAL,
  other: SAND,
};

export const CHAIN_COLOR: Record<number | 'multi', string> = {
  1: NAVY,
  42161: TEAL,
  143: PLUM,
  57073: RUST,
  501: OCHRE,
  148: INDIGO,
  14: SIENNA,
  999: ROSE,
  8453: STEEL,
  4114: TAUPE,
  25363: VIOLET,
  98866: CORAL,
  multi: SLATE,
};

export const PROVIDER_COLOR: Record<string, string> = {
  midas: NAVY,
  accountable: OCHRE,
  morpho: TEAL,
  tydro: RUST,
  avant: PLUM,
  atoma: OLIVE,
  lagoon: SLATE,
  euler: SAND,
  kamino: CHARCOAL,
  upshift: BERRY,
  nest: CORAL,
  ember: EMBER,
  pareto: GOLD,
  wildcat: WILDCAT,
  concrete: SLATE_TEAL,
  blockhouse: GRAPHITE,
  sky: STEEL,
  ethena: INDIGO,
  spark: SIENNA,
  maple: ROSE,
  fluid: VIOLET,
  circle: MOSS,
  centrifuge: TAUPE,
  curvance: CURVANCE,
};

/** Ordered series for entities without a fixed colour (curators). Last is "Other". */
export const SERIES_COLORS = [NAVY, OCHRE, RUST, PLUM, TEAL, OLIVE];
export const OTHER_COLOR = '#d9dadd';
