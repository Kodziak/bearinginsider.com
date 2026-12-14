import { z } from 'zod';
import { classifyUpshift, UPSHIFT_API, upshiftRawSchema } from './upshift';

/**
 * Daily TVL history of the Upshift vaults, for the Overview chart. Written by the indexer pipeline
 * `upshift-history` into api_snapshots (source UPSHIFT_HISTORY_SOURCE), at most once a day.
 *
 * Source: the same public list as `upshift-vaults`, asked once a day with `load_snapshots=true`.
 * Each row then carries `historical_snapshots`, Upshift's own daily readings of the vault
 * (`snapshot_datetime`, `tvl`; checked 2026-12-08: one reading a day at about 00:01, up to 1,249
 * per vault, from August 2024; the datetime has no zone and is read as UTC; `tvl` is the same USD
 * figure as the live `tvl`). The list is about 14.5 MB with them, which is why the hourly
 * snapshot pipeline leaves them out.
 */
export const UPSHIFT_HISTORY_SOURCE = 'upshift:tvl-history';
/** Includes the per-vault snapshot array (deprecated header on the response, still served). */
export const upshiftHistoryUrl = `${UPSHIFT_API}/tokenized_vaults?load_snapshots=true`;

export const upshiftHistoryPointSchema = z.object({
  /** UTC date, YYYY-MM-DD. */
  day: z.string(),
  tvlUsd: z.number(),
});

/** Daily points per in-scope vault, keyed `${chainId}:${address}` like the vault snapshot. */
export const upshiftHistorySnapshotSchema = z.object({
  fetchedAt: z.string(),
  vaults: z.record(z.string(), z.array(upshiftHistoryPointSchema)),
});
export type UpshiftHistorySnapshot = z.infer<typeof upshiftHistorySnapshotSchema>;

const historyRowSchema = z.looseObject({
  historical_snapshots: z
    .array(
      z.looseObject({
        snapshot_datetime: z.string().nullish(),
        tvl: z.number().nullish(),
      }),
    )
    .nullish(),
});

export const upshiftHistoryKey = (chainId: number, address: string) =>
  `${chainId}:${address.toLowerCase()}`;

/**
 * Raw list (with snapshots) to daily points of every vault the vault snapshot lists (same scope
 * filters, so the sum matches the headline's vaults). The last reading of each UTC day wins.
 * Vaults with no usable reading are left out.
 */
export function buildUpshiftHistory(
  list: unknown[],
  now: Date = new Date(),
): UpshiftHistorySnapshot {
  const vaults: UpshiftHistorySnapshot['vaults'] = {};
  for (const r of list) {
    const raw = upshiftRawSchema.safeParse(r);
    if (!raw.success) continue;
    const c = classifyUpshift(raw.data);
    if (!c.in) continue;
    const rows = historyRowSchema.safeParse(r);
    if (!rows.success) continue;
    const byDay = new Map<string, { at: number; tvlUsd: number }>();
    for (const s of rows.data.historical_snapshots ?? []) {
      if (!s.snapshot_datetime || s.tvl === null || s.tvl === undefined || !Number.isFinite(s.tvl))
        continue;
      // No zone in the string: read it as UTC.
      const at = Date.parse(
        /(?:Z|[+-]\d\d:?\d\d)$/.test(s.snapshot_datetime)
          ? s.snapshot_datetime
          : `${s.snapshot_datetime}Z`,
      );
      if (!Number.isFinite(at)) continue;
      const day = new Date(at).toISOString().slice(0, 10);
      const prev = byDay.get(day);
      if (!prev || at >= prev.at) byDay.set(day, { at, tvlUsd: s.tvl });
    }
    if (byDay.size === 0) continue;
    const address = c.chain.kind === 'evm' ? raw.data.address.toLowerCase() : raw.data.address;
    vaults[upshiftHistoryKey(c.chain.chainId, address)] = [...byDay]
      .map(([day, v]) => ({ day, tvlUsd: v.tvlUsd }))
      .toSorted((a, b) => (a.day < b.day ? -1 : 1));
  }
  return { fetchedAt: now.toISOString(), vaults };
}

const DAY_MS = 86_400_000;

/**
 * Sum of per-vault daily series (`{ day: 'YYYY-MM-DD', tvlUsd }`, Kamino's and Upshift's shape) over
 * the vaults `keep` accepts, on the union of their days. A vault counts as 0 before its first
 * point and keeps its last value after its last, so a vault with a missing day does not dip the
 * total. Points without a value are skipped. Days are UTC midnight, epoch ms.
 */
export function sumDailyTvl(
  vaults: Record<string, { day: string; tvlUsd: number | null }[]>,
  keep: (key: string) => boolean,
): { day: number; usd: number }[] {
  const series = Object.entries(vaults)
    .filter(([key]) => keep(key))
    .map(([, pts]) =>
      pts
        .flatMap((p) => {
          const day = Date.parse(`${p.day}T00:00:00Z`);
          return p.tvlUsd === null || !Number.isFinite(p.tvlUsd) || !Number.isFinite(day)
            ? []
            : [{ day: Math.floor(day / DAY_MS) * DAY_MS, usd: p.tvlUsd }];
        })
        .toSorted((a, b) => a.day - b.day),
    );
  const days = [...new Set(series.flatMap((s) => s.map((p) => p.day)))].toSorted((a, b) => a - b);
  const total = new Map<number, number>(days.map((d) => [d, 0]));
  for (const s of series) {
    let i = 0;
    let last = 0;
    for (const day of days) {
      while (i < s.length && s[i]!.day <= day) last = s[i++]!.usd;
      total.set(day, total.get(day)! + last);
    }
  }
  return days.map((day) => ({ day, usd: total.get(day)! }));
}
