import { expect, test } from 'bun:test';
import { netFlowRows, netFlowsSubtitle } from './changes-flows';

const v = (provider: string, flows: number | null) =>
  ({ slug: `${provider}-${flows}`, provider, netFlows30dUsd: flows }) as never;

test('subtitle counts the rows drawn and names the providers with flow data', () => {
  const vaults = [
    v('midas', 5),
    v('midas', 3),
    v('midas', -2),
    v('midas', null),
    v('morpho', null),
  ];
  const rows = netFlowRows(vaults, 5);
  expect(rows).toHaveLength(3);
  expect(netFlowsSubtitle(rows, vaults)).toBe(
    'Tokens minted minus tokens redeemed, at the latest price. The 2 largest inflows and 1 largest outflow. Only Midas products have flow data (3).',
  );
});

test('several providers: names them, and the ones shown when fewer', () => {
  const vaults = [v('midas', 5), v('atoma', 0)];
  const rows = netFlowRows(vaults, 5);
  expect(netFlowsSubtitle(rows, vaults)).toBe(
    'Tokens minted minus tokens redeemed, at the latest price. The 1 largest inflow. 2 products have flow data, from Atoma and Midas; the rows shown are Midas.',
  );
});
