import { z } from 'zod';

export const NYSA_PRIME = '2Qxsj1hi95avkp7sANDmbVT5TwqRPGsutuvJasJK9xL7';
export const NYSA_MARKET = 'https://app.nysa.finance/api/market';

const market = z.object({
  localFork: z.literal(false),
  blockTime: z.number().int().positive(),
  vaults: z.object({
    'rwa-prime': z.object({
      address: z.literal(NYSA_PRIME),
      tokenId: z.literal('svm-usdc'),
      available: z.number().nonnegative(),
      invested: z.number().nonnegative(),
      bufferTarget: z.number().nonnegative(),
      borrowed: z.number().nonnegative(),
    }),
  }),
});

export function parseNysa(payload: unknown, now = Date.now()) {
  const parsed = market.safeParse(payload);
  if (!parsed.success) return null;
  const asOf = parsed.data.blockTime * 1000;
  if (asOf > now + 60_000 || now - asOf > 900_000) return null;
  return { ...parsed.data.vaults['rwa-prime'], asOf };
}

export async function loadNysa() {
  try {
    const response = await fetch(NYSA_MARKET, {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(3000),
    });
    return response.ok ? parseNysa(await response.json()) : null;
  } catch {
    return null;
  }
}
