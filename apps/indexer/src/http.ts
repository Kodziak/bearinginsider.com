/**
 * Every outbound API request says who it is. Some issuer APIs sit behind Cloudflare, which
 * challenges requests with no User-Agent; an honest, identifying one is what it expects.
 */
export const USER_AGENT = 'bearing-indexer/1.0 (+https://bearinginsider.com)';

export const JSON_HEADERS = { accept: 'application/json', 'user-agent': USER_AGENT } as const;
