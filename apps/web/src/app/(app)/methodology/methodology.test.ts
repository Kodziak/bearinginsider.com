import { describe, expect, mock, test } from 'bun:test';
import {
  APY_DROP_CONFIRM_SNAPSHOTS,
  APY_DROP_MIN_PP,
  METRICS,
  NAV_DROP_INCIDENT_PCT,
  NAV_HIGH_MIN_BELOW,
  NAV_HIGH_WINDOW_DAYS,
  SHARE_PRICE_DROP_MIN,
} from '@bearing/core';
import { HOUSE_MAX_DAYS, HOUSE_MIN_DAYS } from '@/lib/house-apy';

// content.ts reaches data.ts (through overview and providers), which is server-only.
mock.module('server-only', () => ({}));
const { CATEGORY_MEANING, CATEGORY_RULES, methodologySections, methodologyText, ratioPct } =
  await import('./content');
const { PROVIDERS } = await import('@/lib/providers');
const { CATEGORY_LABEL } = await import('@/lib/format');

const section = (id: string) => methodologySections().find((s) => s.id === id)!;
const text = (id: string) =>
  section(id)
    .entries.map((e) => [e.body, ...(e.list ?? [])].join(' '))
    .join(' ');

describe('methodology content', () => {
  test('every category has a meaning and a label', () => {
    for (const c of Object.keys(CATEGORY_LABEL)) expect(CATEGORY_MEANING).toHaveProperty(c);
  });

  test('every provider has a category rule and a sources entry', () => {
    const ruled = new Set(CATEGORY_RULES.map((r) => r.provider));
    const sources = section('sources').entries.map((e) => e.title);
    for (const [id, p] of Object.entries(PROVIDERS)) {
      expect(ruled.has(id as never)).toBe(true);
      expect(sources).toContain(p.name);
    }
  });

  test('event thresholds are the constants the rules run on', () => {
    const t = text('events');
    expect(t).toContain(`${NAV_DROP_INCIDENT_PCT}% or more in one update`);
    expect(t).toContain(`more than ${ratioPct(SHARE_PRICE_DROP_MIN)} below the day before`);
    expect(t).toContain(`${APY_DROP_CONFIRM_SNAPSHOTS} hourly snapshots in a row`);
    expect(t).toContain(`${APY_DROP_MIN_PP} percentage points`);
  });

  test('the 30-day APY window matches house-apy.ts, here and in the dictionary', () => {
    const window = `${HOUSE_MIN_DAYS} to ${HOUSE_MAX_DAYS} days`;
    expect(text('apy')).toContain(window);
    const house = METRICS.find((m) => m.id === 'house-apy')!;
    expect(house.formula).toContain(window);
    expect(house.window).toContain(window);
    expect(text('apy')).toContain(
      `more than ${ratioPct(NAV_HIGH_MIN_BELOW)} below its ${NAV_HIGH_WINDOW_DAYS}-day high`,
    );
  });

  test('ratioPct formats ratios without float noise', () => {
    expect(ratioPct(0.0001)).toBe('0.01%');
    expect(ratioPct(0.5)).toBe('50%');
    expect(ratioPct(0.0005)).toBe('0.05%');
  });

  test('the text version carries every section and makes site links absolute', () => {
    const t = methodologyText('https://example.com');
    for (const s of methodologySections()) expect(t).toContain(`## ${s.title}`);
    expect(t).toContain('(https://example.com/providers/midas)');
    expect(t).not.toContain('](/');
  });
});
