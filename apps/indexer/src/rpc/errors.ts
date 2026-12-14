/**
 * Errors that mean "ask for a smaller block range", not "this endpoint is broken".
 * Tenderly's public gateway answers an oversized eth_getLogs with a bare "invalid params" (seen
 * 2026-12-04 on a 100k-block, 100-address Ethereum backfill), so that counts too. The chunker only
 * shrinks down to its minimum, so a genuinely bad request still surfaces as an error.
 */
const RANGE_ERROR =
  /block range|range too large|too many (results|logs)|query returned more than|exceed|response size|limit|invalid params/i;

export function isRangeError(err: unknown): boolean {
  const text = err instanceof Error ? `${err.message} ${String(err.cause ?? '')}` : String(err);
  return RANGE_ERROR.test(text);
}
