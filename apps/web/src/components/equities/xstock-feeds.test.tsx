import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { BridgesTable, OraclesTable } from './xstock-feeds';

const oracles = [
  {
    symbol: 'TSLAx',
    network: 'Ethereum',
    managedBy: 'Chainlink',
    feedType: 'DataStreams',
    feedId: '0x000a1b2c3d4e5f60718293a4b5c6d7e8f9011223344556677889900aabbccdd',
    pythLazerId: null,
    hermesId: null,
    verifierContract: null,
    address: null,
    createdAt: '2025-07-01T10:00:00Z',
  },
  {
    symbol: 'TSLAx',
    network: 'Solana',
    managedBy: 'Pyth',
    feedType: null,
    feedId: null,
    pythLazerId: 1234,
    hermesId: '0xabcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789',
    verifierContract: null,
    address: null,
    createdAt: null,
  },
];
const bridges = [
  {
    network: 'Ethereum',
    chainId: 1,
    address: '0x1111111111111111111111111111111111111111',
    managedBy: 'ChainlinkCCIP',
    sourceNetworks: ['Ethereum', 'Arbitrum'],
    destinationNetworks: ['Arbitrum', 'Base', 'Solana'],
  },
];

describe('xstock feeds tables', () => {
  test('oracles show provider, shortened feed id with full value and date', () => {
    const html = renderToStaticMarkup(<OraclesTable oracles={oracles} />);
    expect(html).toContain('Chainlink');
    expect(html).toContain('Pyth');
    expect(html).toContain(`title="${oracles[0]!.feedId}"`);
    expect(html).toContain('Jul 1, 2025');
  });
  test('bridges show managed by, short address and route count', () => {
    const html = renderToStaticMarkup(<BridgesTable bridges={bridges} />);
    expect(html).toContain('Chainlink CCIP');
    expect(html).toContain('0x1111…1111');
    expect(html).toContain('3 networks');
  });
});
