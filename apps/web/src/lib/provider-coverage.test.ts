import {
  INCIDENT_REVIEWS,
  ONCHAIN_PRODUCTS,
  ONCHAIN_PROVIDERS,
  PROVIDER_EVENT_COVERAGE,
  tokenDeployment,
} from '@bearing/core';
import { PROVIDER_IDS } from '@bearing/core/api';
import { PROVIDER_AUDITS } from '@bearing/registry';
import { describe, expect, test } from 'bun:test';
import { PROVIDER_NAME } from './format';
import { PROVIDER_ORDER, PROVIDERS } from './providers';

/**
 * A new provider is finished only when every place that describes a provider knows it. This fails
 * until it does; the checklist is in CLAUDE.md, "Adding a provider".
 */
const KNOWN = Object.keys(PROVIDERS) as (keyof typeof PROVIDERS)[];

describe('every provider', () => {
  for (const p of KNOWN) {
    test(`${p}: change log, incident review, audits and name`, () => {
      expect(PROVIDER_IDS as readonly string[]).toContain(p);
      expect(PROVIDER_ORDER).toContain(p);
      expect(PROVIDER_NAME[p]).toBeTruthy();
      // What the change log watches (packages/core/src/events.ts).
      expect(PROVIDER_EVENT_COVERAGE[p]?.tracks.length ?? 0).toBeGreaterThan(0);
      // The day it was searched for incidents, also when none was found (curated-incidents.ts).
      expect(INCIDENT_REVIEWS[p as keyof typeof INCIDENT_REVIEWS]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      // Reports, or an entry with no reports and a note saying where we looked (audits.ts).
      const audits = PROVIDER_AUDITS[p];
      expect(audits?.note).toBeTruthy();
    });
  }
});

test('every savings token read on-chain has a deployment date and a known provider', () => {
  for (const product of ONCHAIN_PRODUCTS) {
    expect(`${product.key}: ${tokenDeployment(product.chainId, product.address)?.at}`).toMatch(
      /: \d{4}-\d{2}-\d{2}T/,
    );
    expect(ONCHAIN_PROVIDERS).toContain(product.provider);
    // Events find their tracking start by the slug prefix (lib/events.ts).
    expect(product.key.split('-')[0]).toBe(product.provider);
  }
});
