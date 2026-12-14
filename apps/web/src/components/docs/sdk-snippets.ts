import { SAMPLES } from '@/lib/api/samples';

interface Call {
  /** Method path on the client, e.g. `vaults.list`. */
  method: string;
  /** The path argument, when the method takes one. */
  arg?: 'slug' | 'id';
  /** Whether the method takes a params object. */
  options: boolean;
}

/** The SDK method behind each endpoint (packages/sdk/src/client.ts). */
export const SDK_CALL: Record<string, Call> = {
  '/api/v1/vaults': { method: 'vaults.list', options: true },
  '/api/v1/vaults/{slug}': { method: 'vaults.get', arg: 'slug', options: false },
  '/api/v1/vaults/{slug}/history': { method: 'vaults.history', arg: 'slug', options: true },
  '/api/v1/vaults/{slug}/returns': { method: 'vaults.returns', arg: 'slug', options: false },
  '/api/v1/markets': { method: 'markets.list', options: true },
  '/api/v1/markets/{id}': { method: 'markets.get', arg: 'id', options: false },
  '/api/v1/markets/aave/{id}/history': { method: 'markets.history', arg: 'id', options: true },
  '/api/v1/events': { method: 'events.list', options: true },
  '/api/v1/incidents/curated': { method: 'incidents.curated', options: true },
  '/api/v1/providers': { method: 'providers.list', options: true },
  '/api/v1/overview': { method: 'overview', options: true },
  '/api/v1/benchmarks': { method: 'benchmarks', options: true },
};

const lit = (v: string) => (/^-?\d+(\.\d+)?$/.test(v) ? v : `'${v}'`);

/** TypeScript call for an endpoint, using the same parameters as the curl sample. */
export function sdkSnippet(path: string): string {
  const call = SDK_CALL[path]!;
  const s = SAMPLES[path];
  const args: string[] = [];
  if (call.arg) args.push(`'${s?.params[call.arg] ?? 'example'}'`);
  const query = s?.query
    ? s.query
        .split('&')
        .map((kv) => kv.split('='))
        .map(([k, v]) => `${k}: ${lit(v ?? '')}`)
    : [];
  if (call.options && query.length) args.push(`{ ${query.join(', ')} }`);
  return `import { BearingInsider } from '@bearinginsider/sdk';

const bi = new BearingInsider();
const { data, meta } = await bi.${call.method}(${args.join(', ')});`;
}
