import { expect, test } from 'bun:test';
import { DerivedFactsPipeline } from './derived-facts';

const V = '0xvault';
const src = (role: string, progress = 1) => ({
  chainId: 1,
  address: V,
  role,
  slug: 'midas-x',
  progress,
});

/** A db whose execute() answers by the table named in the query text. */
function fakeDb(answers: { instant?: unknown[]; logs: unknown[] }) {
  return {
    execute: async (q: { queryChunks?: unknown[] }) => {
      const text = JSON.stringify(q.queryChunks ?? q);
      return text.includes('RedeemInstant') && !text.includes("'RedeemRequest'")
        ? (answers.instant ?? [])
        : answers.logs;
    },
  };
}

const H = 3_600_000;

test('redemptions pairs request and approval per vault and hides incomplete products', async () => {
  const now = Date.parse('2026-12-01T00:00:00Z');
  const t = (h: number) => now - 100 * H + h * H;
  const logs = [
    {
      chain_id: 1,
      address: V,
      event: 'RedeemRequest',
      request_id: '0',
      token_out: '0xusdc',
      t: t(0),
    },
    {
      chain_id: 1,
      address: V,
      event: 'SafeApproveRequest',
      request_id: '0',
      token_out: null,
      t: t(10),
    },
    {
      chain_id: 1,
      address: V,
      event: 'RedeemRequestWithCustomRecipient',
      request_id: '1',
      token_out: '0xusdc',
      t: t(1),
    },
  ];
  const p = new DerivedFactsPipeline({
    db: fakeDb({ logs }) as never,
    logger: { child: () => ({}) } as never,
  });
  const snap = await p.redemptions([src('midas.redemption_vault')], now);
  expect(snap.products[0]!.allTime).toMatchObject({
    requests: 2,
    approved: 1,
    open: 1,
    medianHours: 10,
  });
  const hidden = await p.redemptions([src('midas.redemption_vault', 0.5)], now);
  expect(hidden.products[0]!.allTime).toBeNull();
  expect(hidden.overall.products).toBe(0);
});
