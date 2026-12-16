import { describe, expect, test } from 'bun:test';
import { HSTS, httpsRedirect, withHsts } from './https';

describe('httpsRedirect', () => {
  test('plain http on the production host moves to https with path and query', () => {
    const r = httpsRedirect(new Request('http://bearinginsider.com/equities?page=2'));
    expect(r?.status).toBe(308);
    expect(r?.headers.get('location')).toBe('https://bearinginsider.com/equities?page=2');
  });
  test('the scheme Cloudflare reports counts too', () => {
    const viaVisitor = new Request('https://bearinginsider.com/vaults', {
      headers: { 'cf-visitor': '{"scheme":"http"}' },
    });
    expect(httpsRedirect(viaVisitor)?.headers.get('location')).toBe(
      'https://bearinginsider.com/vaults',
    );
    const viaProto = new Request('https://bearinginsider.com/', {
      headers: { 'x-forwarded-proto': 'http' },
    });
    expect(httpsRedirect(viaProto)?.status).toBe(308);
  });
  test('https, other hosts and local previews are served as they are', () => {
    expect(httpsRedirect(new Request('https://bearinginsider.com/vaults'))).toBeNull();
    expect(httpsRedirect(new Request('http://localhost:8787/vaults'))).toBeNull();
    expect(httpsRedirect(new Request('http://bearing.example.workers.dev/'))).toBeNull();
  });
  test('a POST keeps its method through the 308', () => {
    const r = httpsRedirect(
      new Request('http://bearinginsider.com/mcp', { method: 'POST', body: '{}' }),
    );
    expect(r?.status).toBe(308);
  });
});

describe('withHsts', () => {
  test('production responses get the header, others do not', async () => {
    const prod = withHsts(new Request('https://bearinginsider.com/'), new Response('ok'));
    expect(prod.headers.get('strict-transport-security')).toBe(HSTS);
    expect(await prod.text()).toBe('ok');
    const local = withHsts(new Request('http://localhost:8787/'), new Response('ok'));
    expect(local.headers.get('strict-transport-security')).toBeNull();
  });
});
