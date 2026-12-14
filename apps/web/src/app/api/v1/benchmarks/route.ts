import { loadBenchmarks } from '@/lib/api/benchmarks';
import { dayToIso, guardQuery, historyWindow } from '@/lib/api/guards';
import { handle, isoDay, ok, options, parseQuery } from '@/lib/api/http';
import { benchmarksQuery } from '@/lib/api/schemas';
import { isPublic, licenceMeta, type SourceKey } from '@bearing/core/api';

export const OPTIONS = options;

export function GET(req: Request) {
  return handle(req, 'standard', async () => {
    guardQuery(req);
    const q = parseQuery(benchmarksQuery, req);
    const series = q.series;
    // The window bounds the series only; without a series there is nothing to bound.
    const w = series ? historyWindow(q) : null;
    const b = await loadBenchmarks();
    const data = b.build({ series, from: w?.from, to: w?.to });
    const keys: SourceKey[] = ['us-treasury', 'ny-fed-sofr'];
    return ok(data, {
      ...licenceMeta(
        keys.filter((k) => isPublic(k)),
        keys.filter((k) => !isPublic(k)),
      ),
      source: 'U.S. Treasury (13-week bill rates), Federal Reserve Bank of New York (SOFR)',
      asOf: dayToIso(data.tbill.latest?.date ?? data.sofr.latest?.date),
      anchor: 'benchmarks',
      from: w ? isoDay(w.from) : null,
      to: w ? isoDay(w.to) : null,
    });
  });
}
