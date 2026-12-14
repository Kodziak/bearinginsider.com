import 'server-only';
import type { MonthReturn, PeriodicReturns, Window } from '@bearing/core';
import type { ReturnsReadyDto } from '@bearing/core/api';
import type { ReturnsReady } from '@/lib/returns';
import { fin, isoDay } from './http';
import { toIso } from './guards';

const win = (w: Window | null) =>
  w
    ? {
        cumulativeReturn: fin(w.ret),
        from: isoDay(w.fromT),
        to: isoDay(w.toT),
        fromValue: fin(w.fromNav),
        toValue: fin(w.toNav),
      }
    : null;

const periodic = (p: PeriodicReturns) => ({
  asOfDate: isoDay(p.asOf),
  oneMonth: win(p.oneMonth),
  threeMonth: win(p.threeMonth),
  ytd: win(p.ytd),
  oneYear: win(p.oneYear),
  sinceInception: win(p.sinceInception),
  sinceInceptionAnnualised: fin(p.sinceInceptionAnnualised),
});

const monthly = (rows: MonthReturn[]) =>
  rows.map((m) => ({
    month: `${m.year}-${String(m.month).padStart(2, '0')}`,
    cumulativeReturn: fin(m.ret),
    partial: m.partial,
    from: m.fromT === null ? null : isoDay(m.fromT),
    to: m.toT === null ? null : isoDay(m.toT),
  }));

const apy = (a: { apy: number; cumulative: number; actualDays: number } | null) =>
  a ? { apy: fin(a.apy), cumulativeReturn: fin(a.cumulative), days: a.actualDays } : null;

export function returnsDto(r: ReturnsReady): ReturnsReadyDto {
  return {
    status: 'ready',
    slug: r.slug,
    name: r.name,
    measure: r.measure,
    source: r.source,
    asOfDate: isoDay(r.asOf),
    firstObservationDate: isoDay(r.firstT),
    observations: r.observations,
    gapDays: r.gapDays,
    rebasedAt: toIso(r.rebasedAt),
    apy7d: apy(r.apy7),
    apy30d: apy(r.apy30),
    periodic: periodic(r.periodic),
    monthly: monthly(r.monthly),
    benchmark: r.benchmark
      ? {
          label: r.benchmark.label,
          asOfDate: isoDay(r.benchmark.asOf),
          fetchedAt: toIso(r.benchmark.fetchedAt),
          periodic: periodic(r.benchmark.periodic),
          monthly: monthly(r.benchmark.monthly),
        }
      : null,
  };
}
