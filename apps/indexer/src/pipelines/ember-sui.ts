import {
  EMBER_SUI_GRAPHQL,
  EMBER_SUI_PACKAGE,
  SUI_CHAIN_ID,
  emberPriceKeys,
  toEmberSuiOnchain,
  type EmberChainOnchain,
  type EmberSuiVaultJson,
  type EmberSuiWithdrawalFee,
  type EmberVault,
  type FallbackPrice,
} from '@bearing/core';
import { JSON_HEADERS } from '../http';

/**
 * Ember's Sui vault objects, read through Sui's public GraphQL service (packages/core/src/
 * ember-onchain.ts says what each field means). A run: the VaultCreatedEvent list of Ember's
 * package (every vault it ever created, 50 a page), the vault objects with their dynamic fields
 * (multiGetObjects, 8 a request), and the decimals of their coins (aliased coinMetadata, 20 a
 * request): about four requests for Ember's 15 or so live Sui vaults. Only an object whose type is Ember's `vault::Vault` and whose
 * id is in the created list is read. A failed request fails the Sui read for the run; the caller
 * keeps the previous readings.
 */

const TIMEOUT_MS = 30_000;
const VAULT_TYPE = `${EMBER_SUI_PACKAGE}::vault::Vault<`;
const CREATED_EVENT = `${EMBER_SUI_PACKAGE}::events::VaultCreatedEvent`;
/** Pages of 50 VaultCreatedEvent; 34 by 2026-12-18. */
const MAX_EVENT_PAGES = 4;

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

async function gql<T>(
  query: string,
  variables: Record<string, unknown>,
  fetchFn: Fetch,
): Promise<T> {
  const res = await fetchFn(EMBER_SUI_GRAPHQL, {
    method: 'POST',
    headers: { ...JSON_HEADERS, 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`sui graphql -> ${res.status}`);
  const body = (await res.json()) as { data?: T; errors?: { message?: string }[] };
  if (body.errors?.length)
    throw new Error(`sui graphql: ${body.errors.map((e) => e.message).join('; ')}`);
  if (!body.data) throw new Error('sui graphql: no data');
  return body.data;
}

/** Vault ids Ember's package announced, lowercase. */
async function createdVaults(fetchFn: Fetch): Promise<Set<string>> {
  const out = new Set<string>();
  let after: string | null = null;
  for (let page = 0; page < MAX_EVENT_PAGES; page++) {
    const data: {
      events: {
        nodes: { contents: { json: { vault_id?: string } } }[];
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
      };
    } = await gql(
      `query($type: String!, $after: String) {
        events(first: 50, after: $after, filter: { type: $type }) {
          nodes { contents { json } }
          pageInfo { hasNextPage endCursor }
        }
      }`,
      { type: CREATED_EVENT, after },
      fetchFn,
    );
    for (const n of data.events.nodes)
      if (n.contents.json.vault_id) out.add(n.contents.json.vault_id.toLowerCase());
    if (!data.events.pageInfo.hasNextPage) break;
    after = data.events.pageInfo.endCursor;
  }
  return out;
}

interface SuiObject {
  address: string;
  asMoveObject: { contents: { type: { repr: string }; json: EmberSuiVaultJson } } | null;
  dynamicFields: {
    nodes: { name: { json: unknown }; value: { json?: unknown } | null }[];
  } | null;
}

/** `withdrawal_fee` as Sui gives a vector<u8> dynamic field name: base64 of the bytes. */
const WITHDRAWAL_FEE_NAME = Buffer.from('withdrawal_fee').toString('base64');

/** Deposit and receipt coin types of `vault::Vault<D, R>`. */
export function suiVaultCoins(type: string): { deposit: string; receipt: string } | null {
  if (!type.startsWith(VAULT_TYPE) || !type.endsWith('>')) return null;
  const [deposit, receipt, ...rest] = type.slice(VAULT_TYPE.length, -1).split(',');
  if (!deposit || !receipt || rest.length) return null;
  return { deposit: deposit.trim(), receipt: receipt.trim() };
}

export interface EmberSuiResult {
  /** By `${SUI_CHAIN_ID}:${vault id}`. */
  chains: Map<string, EmberChainOnchain>;
  checkpoint: { number: number; time: string };
  created: number;
  errors: string[];
}

const batches = <T>(xs: T[], n: number): T[][] =>
  Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** Reads every listed Sui vault of Ember's package. Throws when Sui does not answer. */
export async function readEmberSui(o: {
  vaults: EmberVault[];
  fallback: ReadonlyMap<string, FallbackPrice>;
  fetch?: Fetch;
}): Promise<EmberSuiResult> {
  const fetchFn = o.fetch ?? fetch;
  const ids = [
    ...new Set(
      o.vaults.flatMap((v) =>
        v.chains.filter((c) => c.chainId === SUI_CHAIN_ID).map((c) => c.address.toLowerCase()),
      ),
    ),
  ];
  const errors: string[] = [];
  const chains = new Map<string, EmberChainOnchain>();
  const created = await createdVaults(fetchFn);
  const known = ids.filter((id) => {
    if (created.has(id)) return true;
    errors.push(`sui ${id}: not created by Ember's vault package, not read`);
    return false;
  });
  // Sui's public service answers at most 21 backing-store lookups a request (an object with its
  // dynamic fields is two, a coin's metadata one): batches of 8 objects and of 20 coins.
  const objects: SuiObject[] = [];
  let checkpoint = { number: 0, time: '' };
  for (const keys of batches(known, 8)) {
    const data = await gql<{
      checkpoint: { sequenceNumber: number; timestamp: string };
      multiGetObjects: (SuiObject | null)[];
    }>(
      `query($keys: [ObjectKey!]!) {
        checkpoint { sequenceNumber timestamp }
        multiGetObjects(keys: $keys) {
          address
          asMoveObject { contents { type { repr } json } }
          dynamicFields { nodes { name { json } value { ... on MoveValue { json } } } }
        }
      }`,
      { keys: keys.map((address) => ({ address })) },
      fetchFn,
    );
    checkpoint = {
      number: Number(data.checkpoint.sequenceNumber),
      time: new Date(data.checkpoint.timestamp).toISOString(),
    };
    objects.push(...data.multiGetObjects.filter((x): x is SuiObject => x !== null));
  }
  const coinsOf = new Map(
    objects.map((x) => [
      x.address.toLowerCase(),
      suiVaultCoins(x.asMoveObject?.contents.type.repr ?? ''),
    ]),
  );
  const coinTypes = [
    ...new Set([...coinsOf.values()].flatMap((c) => (c ? [c.deposit, c.receipt] : []))),
  ];
  const decimals = new Map<string, number>();
  for (const group of batches(coinTypes, 20)) {
    const meta = await gql<Record<string, { decimals: number | null } | null>>(
      `query { ${group
        .map((t, i) => `c${i}: coinMetadata(coinType: ${JSON.stringify(t)}) { decimals }`)
        .join('\n')} }`,
      {},
      fetchFn,
    );
    group.forEach((t, i) => {
      const d = meta[`c${i}`]?.decimals;
      if (typeof d === 'number') decimals.set(t, d);
    });
  }
  for (const id of known) {
    const x = objects.find((y) => y.address.toLowerCase() === id);
    const coins = coinsOf.get(id);
    if (!x?.asMoveObject || !coins) {
      errors.push(`sui ${id}: not an Ember vault object`);
      continue;
    }
    const feeField = x.dynamicFields?.nodes.find((n) => n.name.json === WITHDRAWAL_FEE_NAME);
    const key = emberPriceKeys(SUI_CHAIN_ID, coins.deposit).find((k) => o.fallback.has(k));
    const p = key ? o.fallback.get(key) : undefined;
    const reading = toEmberSuiOnchain(
      x.asMoveObject.contents.json,
      (feeField?.value?.json as EmberSuiWithdrawalFee | undefined) ?? null,
      {
        implementation: EMBER_SUI_PACKAGE,
        coinDecimals: decimals.get(coins.deposit),
        receiptDecimals: decimals.get(coins.receipt),
        checkpoint: checkpoint.number,
        checkpointAt: checkpoint.time,
        assetUsd: p ? { price: p.price, source: p.source, at: p.at } : null,
      },
    );
    // `paused` is the vault-wide flag. The package can also pause single operations through
    // boolean dynamic fields (df_get_bool; none set on 2026-12-18) whose names we have no source
    // for: while one is set, the pause state is not known.
    const flags = (x.dynamicFields?.nodes ?? []).filter((n) => n.value?.json === true);
    if (flags.length) {
      reading.depositsPaused = null;
      reading.withdrawalsPaused = null;
      const names = flags.map((n) =>
        typeof n.name.json === 'string' ? Buffer.from(n.name.json, 'base64').toString() : '?',
      );
      errors.push(`sui ${id}: operation flags set (${names.join(', ')}), pause state not read`);
    }
    for (const e of reading.errors) errors.push(`sui ${id}: ${e}`);
    chains.set(`${SUI_CHAIN_ID}:${id}`, reading);
  }
  return { chains, checkpoint, created: created.size, errors };
}
