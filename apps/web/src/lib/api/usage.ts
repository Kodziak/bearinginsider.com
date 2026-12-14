import type { AnalyticsBinding, LimitClass } from './limits';

export interface UsagePoint {
  path: string;
  cls: LimitClass;
  status: number;
  country: string;
  keyName: string;
  durationMs: number;
  limited: boolean;
}

/** One Analytics Engine data point per request. No IP, no query string, no key material. */
export function writeUsage(binding: AnalyticsBinding | undefined, p: UsagePoint): void {
  if (!binding) return;
  try {
    binding.writeDataPoint({
      indexes: [p.path.slice(0, 96)],
      blobs: [p.path, p.cls, String(p.status), p.country, p.keyName],
      doubles: [Math.round(p.durationMs), p.limited ? 1 : 0],
    });
  } catch (e) {
    console.error('usage write failed', e);
  }
}
