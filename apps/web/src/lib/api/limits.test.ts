import { describe, expect, test } from 'bun:test';
import { Breaker, checkLimit, pathTemplate, type ApiEnv, type RateLimitBinding } from './limits';

const fake = (success: boolean, seen: string[] = []): RateLimitBinding => ({
  async limit({ key }) {
    seen.push(key);
    return { success };
  },
});

describe('checkLimit', () => {
  test('allows everything when the binding is missing', async () => {
    expect(await checkLimit({}, 'standard', false, '1.1.1.1')).toEqual({
      limit: 20,
      limited: false,
    });
    expect(await checkLimit(undefined, 'mcp', true, 'x')).toEqual({ limit: 600, limited: false });
  });
  test('picks the binding and limit by class and tier', async () => {
    const seen: string[] = [];
    const env: ApiEnv = { RL_HEAVY: fake(false, seen), RL_HEAVY_KEYED: fake(true, seen) };
    expect(await checkLimit(env, 'heavy', false, 'ip')).toEqual({ limit: 20, limited: true });
    expect(await checkLimit(env, 'heavy', true, 'k:h')).toEqual({ limit: 200, limited: false });
    expect(seen).toEqual(['ip', 'k:h']);
  });
  test('fails open when the binding throws', async () => {
    const env: ApiEnv = {
      RL_MCP: {
        limit: async () => {
          throw new Error('boom');
        },
      },
    };
    expect((await checkLimit(env, 'mcp', false, 'ip')).limited).toBe(false);
  });
});

describe('Breaker', () => {
  test('opens on the third failure within 60 s, closes after 60 s', () => {
    const b = new Breaker();
    b.failure(0);
    b.failure(10_000);
    expect(b.isOpen(10_001)).toBe(false);
    b.failure(20_000);
    expect(b.isOpen(20_001)).toBe(true);
    expect(b.isOpen(79_999)).toBe(true);
    expect(b.isOpen(80_001)).toBe(false);
  });
  test('failures older than the window do not count', () => {
    const b = new Breaker();
    b.failure(0);
    b.failure(30_000);
    b.failure(70_000);
    expect(b.isOpen(70_001)).toBe(false);
  });
});

test('pathTemplate collapses ids', () => {
  expect(pathTemplate('/api/v1/vaults')).toBe('/api/v1/vaults');
  expect(pathTemplate('/api/v1/vaults/midas-mtbill/history')).toBe('/api/v1/vaults/:id/history');
  expect(pathTemplate('/api/v1/markets/aave/123/history')).toBe('/api/v1/markets/aave/:id/history');
  expect(pathTemplate('/api/v1/incidents/curated')).toBe('/api/v1/incidents/curated');
});
